-- Explicit, expiring read-only access to selected original public notices.
-- No bearer credential in plaintext, no direct Data API access by app users.
create table public.tender_public_tokens (
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null,
 issuer_id uuid not null,
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
 selection jsonb not null check(jsonb_typeof(selection)='array' and jsonb_array_length(selection) between 1 and 5),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 used integer not null default 0 check(used between 0 and 20),
 window_at timestamptz,
 window_used integer not null default 0 check(window_used between 0 and 5),
 check(expires_at>created_at and expires_at<=created_at+interval '24 hours'),
 foreign key(workspace_id,issuer_id) references public.workspace_members(workspace_id,user_id) on delete cascade
);
create index tender_public_tokens_issuer_idx on public.tender_public_tokens(workspace_id,issuer_id);
create index tender_public_tokens_recent_idx on public.tender_public_tokens(workspace_id,created_at desc);
create table public.tender_public_read_budget (
 singleton boolean primary key check(singleton),
 window_at timestamptz not null,
 used integer not null check(used between 0 and 60)
);
insert into public.tender_public_read_budget values(true,date_trunc('minute',now()),0);
alter table public.tender_public_tokens enable row level security;
alter table public.tender_public_read_budget enable row level security;
revoke all on public.tender_public_tokens,public.tender_public_read_budget from public,anon,authenticated,service_role;
grant select,insert on public.tender_public_tokens to service_role;
grant update(revoked_at,used,window_at,window_used) on public.tender_public_tokens to service_role;
grant select,update on public.tender_public_read_budget to service_role;
-- Only scanner originals or exact recovery with source proof; manual case
-- cards, ambiguous/changed notices and arbitrary URL parameters are excluded.
-- No current deadline, buyer identity, costs, internal stages or private IDs
-- in the exported projection. Publication date is the original notice date.
create function public.tender_public_record(p_workspace uuid,p_id uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 select jsonb_build_object('source',c.source,'noticeNumber',c.external_id,
  'title',c.title,'publishedAt',to_char(c.published_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'officialUrl',c.source_url)
 from public.tender_cases c
 where c.workspace_id=p_workspace and c.id=p_id
   and c.published_at is not null and c.published_at<=now()
   and length(btrim(c.title)) between 1 and 350
   and c.revision_key is null and c.source_revision_published_at is null
   and ((c.source='bzp' and c.external_id ~ '^[0-9]{4}/BZP [0-9]{8}/01$'
      and (c.source_url ~* '^https://ezamowienia\.gov\.pl/mo-client-board/bzp/notice-details/id/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
         or c.source_url='https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/'||replace(replace(c.external_id,'/','%2F'),' ','%20')))
    or (c.source='ted' and c.external_id ~ '^[0-9]{1,6}-[0-9]{4}$'
      and c.source_url='https://ted.europa.eu/pl/notice/-/detail/'||c.external_id))
   and (select count(*) from public.tender_events e where e.workspace_id=p_workspace and e.tender_id=p_id and e.kind='source_added')=1
   and exists(select 1 from public.tender_events e where e.workspace_id=p_workspace and e.tender_id=p_id
     and e.kind='source_added' and e.detail->>'source_url'=c.source_url
     and (e.detail->>'notice_external_id' is null or e.detail->>'notice_external_id'=c.external_id)
     and (e.actor_id is null or
       (c.source='bzp' and e.detail->>'discovery'='bzp_exact_recovery' and e.detail->>'json_sha256' ~ '^[a-f0-9]{64}$')
       or (c.source='ted' and e.detail->>'discovery'='ted_exact_recovery' and e.detail->>'xml_sha256' ~ '^[a-f0-9]{64}$')))
   and not exists(select 1 from public.tender_events e where e.workspace_id=p_workspace and e.tender_id=p_id and e.kind='source_change')
$$;
create function public.tender_public_candidates(p_workspace uuid,p_actor uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 select case when not exists(select 1 from public.workspace_members m where m.workspace_id=p_workspace and m.user_id=p_actor and m.role in ('owner','admin')) then null
 else jsonb_build_object('records',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'record',r.record) order by r.published_at desc,r.id)
    from (select c.id,c.published_at,public.tender_public_record(p_workspace,c.id) record from
     (select id,published_at from public.tender_cases where workspace_id=p_workspace order by published_at desc nulls last,id limit 100) c) r
    where r.record is not null),'[]'::jsonb),
   'limited',(select count(*) from (select 1 from public.tender_cases where workspace_id=p_workspace limit 101) as q)>100,
   'tokens',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'createdAt',t.created_at,'expiresAt',t.expires_at,'revokedAt',t.revoked_at,'used',t.used,'notices',(select jsonb_agg(s.value->'record'->>'noticeNumber') from jsonb_array_elements(t.selection) s)) order by t.created_at desc,t.id)
    from (select id,created_at,expires_at,revoked_at,used,selection from public.tender_public_tokens where workspace_id=p_workspace order by created_at desc,id limit 50) t),'[]'::jsonb))
 end
$$;
create function public.issue_tender_public_token(p_workspace uuid,p_actor uuid,p_hash text,p_selection jsonb,p_hours integer)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare t_now timestamptz:=clock_timestamp(); x jsonb; tid uuid; seen uuid[]:='{}'; rec jsonb; token_id uuid; expires timestamptz;
begin
 if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_hours is null or p_hours not in (1,4,24) or p_selection is null or jsonb_typeof(p_selection)<>'array' or jsonb_array_length(p_selection) not between 1 and 5 then return null;end if;
 perform pg_advisory_xact_lock(hashtextextended('tender-public-token:'||p_workspace::text,0));
 perform 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role in ('owner','admin') for share;
 if not found then return null;end if;
 if (select count(*) from public.tender_public_tokens where workspace_id=p_workspace and revoked_at is null and expires_at>t_now and used<20)>=5
 or (select count(*) from public.tender_public_tokens where workspace_id=p_workspace and created_at>t_now-interval '24 hours')>=20 then return null;end if;
 for x in select value from jsonb_array_elements(p_selection) loop
  if jsonb_typeof(x)<>'object' or not(x ? 'id' and x ? 'record') or x-'id'-'record'<>'{}'::jsonb or x->>'id' is null or x->>'id' !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then return null;end if;
  tid=(x->>'id')::uuid;
  if tid=any(seen) then return null;end if;
  seen=array_append(seen,tid);
  rec=public.tender_public_record(p_workspace,tid);
  if rec is null or rec is distinct from x->'record' then return null;end if;
 end loop;
 expires=t_now+make_interval(hours=>p_hours);
 insert into public.tender_public_tokens(workspace_id,issuer_id,token_hash,selection,created_at,expires_at)
 values(p_workspace,p_actor,p_hash,p_selection,t_now,expires) returning id into token_id;
 return jsonb_build_object('id',token_id,'expiresAt',expires);
end $$;
create function public.revoke_tender_public_token(p_workspace uuid,p_actor uuid,p_id uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 if not exists(select 1 from public.workspace_members where workspace_id=p_workspace and user_id=p_actor and role in ('owner','admin')) then return false;end if;
 update public.tender_public_tokens set revoked_at=coalesce(revoked_at,clock_timestamp()) where workspace_id=p_workspace and id=p_id;
 return found;
end $$;
create function public.read_tender_public_token(p_hash text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare t public.tender_public_tokens%rowtype; t_now timestamptz; minute_at timestamptz; x jsonb; rec jsonb; records jsonb:='[]'; remaining integer;
begin
 if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('state','denied');end if;
 select * into t from public.tender_public_tokens where token_hash=p_hash for update;
 t_now=clock_timestamp();minute_at=date_trunc('minute',t_now);
 if not found or t.revoked_at is not null or t.expires_at<=t_now then return jsonb_build_object('state','denied');end if;
 if not exists(select 1 from public.workspace_members where workspace_id=t.workspace_id and user_id=t.issuer_id and role in ('owner','admin')) then
  update public.tender_public_tokens set revoked_at=t_now where id=t.id;return jsonb_build_object('state','denied');
 end if;
 if t.used>=20 or (t.window_at=minute_at and t.window_used>=5) then return jsonb_build_object('state','limit');end if;
 -- All selected snapshots must still match. No subset, no automatic new scope.
 for x in select value from jsonb_array_elements(t.selection) loop
  rec=public.tender_public_record(t.workspace_id,(x->>'id')::uuid);
  if rec is null or rec is distinct from x->'record' then
   update public.tender_public_tokens set revoked_at=t_now where id=t.id;return jsonb_build_object('state','denied');
  end if;
  records=records||jsonb_build_array(rec);
 end loop;
 -- Shared global limit using one transactional row. Invalid bearer tokens do
 -- not consume the successful-read budget. Per-token row lock prevents races.
 update public.tender_public_read_budget set window_at=minute_at,
 used=case when window_at=minute_at then used+1 else 1 end
 where singleton and (window_at<minute_at or (window_at=minute_at and used<60));
 if not found then return jsonb_build_object('state','limit');end if;
 update public.tender_public_tokens set used=used+1,window_at=minute_at,
 window_used=case when window_at=minute_at then window_used+1 else 1 end where id=t.id returning 20-used into remaining;
 return jsonb_build_object('state','ok','records',records,'remaining',remaining);
end $$;
revoke all on function public.tender_public_record(uuid,uuid),public.tender_public_candidates(uuid,uuid),public.issue_tender_public_token(uuid,uuid,text,jsonb,integer),public.revoke_tender_public_token(uuid,uuid,uuid),public.read_tender_public_token(text) from public,anon,authenticated;
grant execute on function public.tender_public_record(uuid,uuid),public.tender_public_candidates(uuid,uuid),public.issue_tender_public_token(uuid,uuid,text,jsonb,integer),public.revoke_tender_public_token(uuid,uuid,uuid),public.read_tender_public_token(text) to service_role;

-- Permanent invalidation on a role downgrade, even if the same membership is
-- promoted before its next read. Membership deletion already cascades.
-- Existing membership writes remain service-role protected; invoker only.
create function public.revoke_tender_public_on_role_loss()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
begin
 update public.tender_public_tokens set revoked_at=clock_timestamp()
 where workspace_id=old.workspace_id and issuer_id=old.user_id and revoked_at is null and expires_at>clock_timestamp();
 return new;
end $$;
revoke all on function public.revoke_tender_public_on_role_loss() from public,anon,authenticated,service_role;
create trigger tender_public_role_loss after update of role on public.workspace_members
 for each row when (old.role in ('owner','admin') and new.role not in ('owner','admin'))
 execute function public.revoke_tender_public_on_role_loss();
