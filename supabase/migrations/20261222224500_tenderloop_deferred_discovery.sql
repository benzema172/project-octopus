-- Bounded official discovery overflow. Service-role only, never a case or
-- verified map point. Workspace isolation enforced by RLS and explicit RPC scope.
create table public.tender_deferred_discovery(
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 source text not null check(source in ('bzp','ted')),
 external_id text not null check(length(external_id)<=40),
 offer_deadline timestamptz not null,
 notice jsonb not null check(jsonb_typeof(notice)='object' and octet_length(notice::text)<=24000),
 revision_published_at timestamptz,
 revision_id text check(length(revision_id)<=200),
 revision_conflict boolean not null default false,
 first_seen_at timestamptz not null default now(),
 next_at timestamptz not null default now(),
 attempts integer not null default 0 check(attempts between 0 and 6),
 primary key(workspace_id,source,external_id),
 check((notice->>'source'=source and notice->>'external_id'=external_id) is true),
 check((source='bzp' and external_id ~ '^[0-9]{4}/BZP [0-9]{8}/01$') or (source='ted' and external_id ~ '^[0-9]{1,9}-[0-9]{4}$')),
 check((revision_published_at is null)=(revision_id is null))
);
alter table public.tender_deferred_discovery enable row level security;
revoke all on public.tender_deferred_discovery from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.tender_deferred_discovery to service_role;
create index tender_deferred_due on public.tender_deferred_discovery(workspace_id,next_at,first_seen_at) where attempts<6;
create index tender_deferred_expiry on public.tender_deferred_discovery(workspace_id,offer_deadline);

-- Claim only ten, with a durable bounded lease/backoff. A failed scan leaves
-- rows recoverable; no repeated same-run provider lookups. Cleanup bounded by
-- the workspace's hard capacity, plus delete rows already represented as cases.
create function public.claim_tender_deferred_discovery(p_workspace_id uuid,p_now timestamptz,p_updates jsonb default '[]'::jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare claimed jsonb; u record; hit_source text; hit_id text; hit_count integer;
begin
 if jsonb_typeof(p_updates)<>'array' or jsonb_array_length(p_updates)>1200 then raise exception 'Invalid deferred updates'; end if;
 perform pg_advisory_xact_lock(hashtextextended('tender-deferred:'||p_workspace_id::text,0));
 -- Amendments discovered between replay windows must not vanish. Match
 -- exact prior ID, or a uniquely linked official procedure reference. For
 -- BZP previous-version links the official number family and ref must agree.
 for u in select * from jsonb_to_recordset(p_updates) as x(source text,external_id text,prior_external_id text,reference text,published_at timestamptz,offer_deadline timestamptz,revision_id text)
 order by published_at,revision_id loop
  select count(*),min(d.source),min(d.external_id) into hit_count,hit_source,hit_id
  from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id and d.source=u.source
   and (d.external_id=u.prior_external_id or
    (u.reference is not null and d.notice->>'reference'=u.reference and
      (u.prior_external_id is null or (u.source='bzp' and left(d.external_id,-3)=left(u.prior_external_id,-3)))))
   and (d.notice->>'published_at')::timestamptz<=u.published_at;
  if hit_count=1 and (u.prior_external_id=hit_id or not exists(select 1 from public.tender_cases c where c.workspace_id=p_workspace_id and c.source=u.source and c.reference=u.reference)) then
   update public.tender_deferred_discovery d set
    revision_conflict=case when d.revision_published_at=u.published_at and d.offer_deadline<>u.offer_deadline then true when d.revision_published_at is null or d.revision_published_at<u.published_at then false else d.revision_conflict end,
    offer_deadline=case when d.revision_published_at is null or d.revision_published_at<u.published_at then u.offer_deadline else d.offer_deadline end,
    revision_id=case when d.revision_published_at is null or d.revision_published_at<u.published_at then u.revision_id else d.revision_id end,
    revision_published_at=case when d.revision_published_at is null or d.revision_published_at<u.published_at then u.published_at else d.revision_published_at end
   where d.workspace_id=p_workspace_id and d.source=hit_source and d.external_id=hit_id;
  end if;
 end loop;
 delete from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id and
 ((d.offer_deadline<=p_now and (not d.revision_conflict or d.offer_deadline+interval '7 days'<=p_now)) or exists(select 1 from public.tender_cases c where c.workspace_id=p_workspace_id and c.source=d.source and c.external_id=d.external_id));
 with candidates as (
 select d.source,d.external_id from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id and d.next_at<=p_now and d.attempts<6 and not d.revision_conflict
 order by d.first_seen_at,d.source,d.external_id limit 10 for update skip locked
 ), claimed_rows as (
 update public.tender_deferred_discovery d set attempts=d.attempts+1,next_at=p_now+make_interval(hours=>least(168,2*(2^d.attempts)::integer))
 from candidates c where d.workspace_id=p_workspace_id and d.source=c.source and d.external_id=c.external_id
 returning d.source,d.external_id,d.offer_deadline,d.notice,d.revision_published_at,d.revision_id,d.attempts
 ) select coalesce(jsonb_agg(to_jsonb(claimed_rows)),'[]'::jsonb) into claimed from claimed_rows;
 return jsonb_build_object('claims',claimed,'known',(select coalesce(jsonb_agg(jsonb_build_object(
 'source',d.source,'external_id',d.external_id,'offer_deadline',d.offer_deadline,'revision_published_at',d.revision_published_at,'revision_id',d.revision_id,'revision_conflict',d.revision_conflict
 )),'[]'::jsonb) from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id));
end $$;
revoke all on function public.claim_tender_deferred_discovery(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.claim_tender_deferred_discovery(uuid,timestamptz,jsonb) to service_role;

create function public.store_tender_deferred_discovery(p_workspace_id uuid,p_now timestamptz,p_entries jsonb,p_done jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare e record; size_now integer; admitted integer:=0; overflow integer:=0;
begin
 if jsonb_typeof(p_entries)<>'array' or jsonb_array_length(p_entries)>80 or jsonb_typeof(p_done)<>'array' or jsonb_array_length(p_done)>10 then raise exception 'Invalid deferred batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended('tender-deferred:'||p_workspace_id::text,0));
 delete from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id and
 ((d.offer_deadline<=p_now and (not d.revision_conflict or d.offer_deadline+interval '7 days'<=p_now)) or exists(select 1 from public.tender_cases c where c.workspace_id=p_workspace_id and c.source=d.source and c.external_id=d.external_id)
 or exists(select 1 from jsonb_to_recordset(p_done) as x(source text,external_id text) where x.source=d.source and x.external_id=d.external_id));
 select count(*) into size_now from public.tender_deferred_discovery where workspace_id=p_workspace_id;
 for e in select * from jsonb_to_recordset(p_entries) as x(source text,external_id text,offer_deadline timestamptz,notice jsonb,revision_published_at timestamptz,revision_id text)
 loop
 if e.offer_deadline<=p_now then continue; end if;
 if exists(select 1 from public.tender_cases c where c.workspace_id=p_workspace_id and c.source=e.source and c.external_id=e.external_id) then continue; end if;
 if exists(select 1 from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id and d.source=e.source and d.external_id=e.external_id) then
 update public.tender_deferred_discovery d set
  notice=e.notice,
  revision_conflict=case when e.revision_published_at>d.revision_published_at then false else d.revision_conflict end,
  offer_deadline=case when d.revision_published_at is not null and (e.revision_published_at is null or e.revision_published_at<=d.revision_published_at) then d.offer_deadline else e.offer_deadline end,
  revision_published_at=case when d.revision_published_at is not null and (e.revision_published_at is null or e.revision_published_at<=d.revision_published_at) then d.revision_published_at else e.revision_published_at end,
  revision_id=case when d.revision_published_at is not null and (e.revision_published_at is null or e.revision_published_at<=d.revision_published_at) then d.revision_id else e.revision_id end
  where d.workspace_id=p_workspace_id and d.source=e.source and d.external_id=e.external_id;
 elsif size_now<400 then
 insert into public.tender_deferred_discovery(workspace_id,source,external_id,offer_deadline,notice,revision_published_at,revision_id,next_at)
 values(p_workspace_id,e.source,e.external_id,e.offer_deadline,e.notice,e.revision_published_at,e.revision_id,p_now+interval '2 hours');
 size_now:=size_now+1;admitted:=admitted+1;
 else overflow:=overflow+1;end if;
 end loop;
 return jsonb_build_object('queued',size_now,'admitted',admitted,'overflow',overflow,'exhausted',(select count(*) from public.tender_deferred_discovery where workspace_id=p_workspace_id and (attempts=6 or revision_conflict)));
end $$;
revoke all on function public.store_tender_deferred_discovery(uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.store_tender_deferred_discovery(uuid,timestamptz,jsonb,jsonb) to service_role;
