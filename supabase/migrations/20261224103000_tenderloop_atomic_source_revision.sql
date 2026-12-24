-- Atomic case revision and audit event, with durable publication chronology for
-- a deadline pre-applied at discovery (including deferred replay).
alter table public.tender_cases add column source_revision_published_at timestamptz;
create function public.apply_tender_source_revision(
 p_workspace_id uuid,p_tender_id uuid,p_expected_revision text,p_expected_deadline timestamptz,
 p_revision text,p_published_at timestamptz,p_declared_deadline timestamptz,p_source_url text,p_title text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.tender_cases%rowtype; prior_pub timestamptz; manual_at timestamptz; next_due timestamptz;
begin
 if nullif(btrim(p_revision),'') is null or p_published_at is null or nullif(btrim(p_source_url),'') is null then raise exception 'Invalid source revision';end if;
 select * into c from public.tender_cases where workspace_id=p_workspace_id and id=p_tender_id for update;
 if not found then return jsonb_build_object('state','conflict');end if;
 if c.revision_key=p_revision or exists(select 1 from public.tender_events e where e.workspace_id=p_workspace_id and e.tender_id=p_tender_id and e.kind='source_change' and e.detail->>'revision'=p_revision) then
  return jsonb_build_object('state','duplicate');
 end if;
 if c.revision_key is distinct from p_expected_revision or c.offer_deadline is distinct from p_expected_deadline then return jsonb_build_object('state','conflict');end if;
 select max((e.detail->>'published_at')::timestamptz) into prior_pub from public.tender_events e
  where e.workspace_id=p_workspace_id and e.tender_id=p_tender_id and e.kind='source_change';
 prior_pub=greatest(prior_pub,c.source_revision_published_at,c.published_at);
 if p_published_at<prior_pub then return jsonb_build_object('state','duplicate');end if;
 if p_declared_deadline is not null and p_declared_deadline is distinct from c.offer_deadline then
  if p_published_at=prior_pub then return jsonb_build_object('state','conflict');end if;
  select max(e.created_at) into manual_at from public.tender_events e where e.workspace_id=p_workspace_id and e.tender_id=p_tender_id
   and e.kind='case_changed' and e.detail @> '{"fields":["offer_deadline"]}'::jsonb;
  if p_published_at<=manual_at then return jsonb_build_object('state','conflict');end if;
 end if;
 next_due=coalesce(p_declared_deadline,c.offer_deadline);
 update public.tender_cases set revision_key=p_revision,offer_deadline=next_due,source_revision_published_at=p_published_at
  where workspace_id=p_workspace_id and id=p_tender_id;
 insert into public.tender_events(workspace_id,tender_id,kind,detail) values(p_workspace_id,p_tender_id,'source_change',
  jsonb_build_object('revision',p_revision,'published_at',p_published_at,'source_url',p_source_url,
  'old_deadline',c.offer_deadline,'new_deadline',next_due,'title',p_title,'may_change_scope',true));
 return jsonb_build_object('state','applied','old_deadline',c.offer_deadline,'new_deadline',next_due);
end $$;
revoke all on function public.apply_tender_source_revision(uuid,uuid,text,timestamptz,text,timestamptz,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.apply_tender_source_revision(uuid,uuid,text,timestamptz,text,timestamptz,timestamptz,text,text) to service_role;

create or replace function public.claim_tender_deferred_discovery(p_workspace_id uuid,p_now timestamptz,p_updates jsonb default '[]'::jsonb)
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
   and ((u.prior_external_id in (d.external_id,d.revision_id) and
      (nullif(u.reference,'') is null or nullif(d.notice->>'reference','') is null or d.notice->>'reference'=u.reference
       or (u.source='bzp' and left(d.external_id,-3) in (u.reference,d.notice->>'reference'))
       or (u.source='ted' and d.external_id in (u.reference,d.notice->>'reference')))) or
    (u.reference is not null and d.notice->>'reference'=u.reference and
      (u.prior_external_id is null or (u.source='bzp' and left(d.external_id,-3)=left(u.prior_external_id,-3)))))
   and (d.notice->>'published_at')::timestamptz<=u.published_at;
  if hit_count=1 and not exists(select 1 from public.tender_cases c
     where c.workspace_id=p_workspace_id and c.source=u.source and c.reference=u.reference)
     and not exists(select 1 from public.tender_deferred_discovery other
     where other.workspace_id=p_workspace_id and other.source=u.source and other.external_id<>hit_id and other.notice->>'reference'=u.reference) then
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

create or replace function public.store_tender_deferred_discovery(p_workspace_id uuid,p_now timestamptz,p_entries jsonb,p_done jsonb)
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
  revision_conflict=case when e.revision_published_at=d.revision_published_at and e.offer_deadline<>d.offer_deadline then true
    when e.revision_published_at is not null and (d.revision_published_at is null or e.revision_published_at>d.revision_published_at) then false else d.revision_conflict end,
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
