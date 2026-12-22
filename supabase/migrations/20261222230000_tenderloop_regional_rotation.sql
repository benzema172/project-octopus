-- Optional supplementary regional BZP rotation, not a second daily national scan.
-- Existing 20:00 scheduler unchanged; no cron job, network action or enabled
-- profile is installed by this migration. Buyer province is not worksite.
create table public.tender_regional_rotation (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 enabled boolean not null default false,
 provinces text[] not null default '{}',
 windows text[] not null default '{}',
 cadence_days integer not null default 1 check(cadence_days in (1,2,3,7)),
 updated_at timestamptz not null default now(),
 check(cardinality(provinces)<=4 and array_position(provinces,null) is null and provinces <@ array['PL02','PL04','PL06','PL08','PL10','PL12','PL14','PL16','PL18','PL20','PL22','PL24','PL26','PL28','PL30','PL32']),
 check(cardinality(windows)<=6 and array_position(windows,null) is null and windows <@ array['recent','d15-22','d23-30','d31-40','d41-50','d51-60']),
 check(not enabled or (cardinality(provinces)>0 and cardinality(windows)>0))
);
-- Dispatch reservation ledger only. A matching tender_scan_runs row is the
-- sole evidence that the scoped scan itself was actually started/completed.
create table public.tender_regional_dispatches (
 dispatch_day date primary key,
 -- Retain anonymous day reservation after tenant deletion so the global cap
 -- cannot reset mid-day. No tender/customer data is retained.
 workspace_id uuid references public.workspaces(id) on delete set null,
 province text not null check(province in ('PL02','PL04','PL06','PL08','PL10','PL12','PL14','PL16','PL18','PL20','PL22','PL24','PL26','PL28','PL30','PL32')),
 window_id text not null check(window_id in ('recent','d15-22','d23-30','d31-40','d41-50','d51-60')),
 run_key text not null,
 created_at timestamptz not null default now()
);
create index tender_regional_dispatch_scope on public.tender_regional_dispatches(workspace_id,province,window_id,dispatch_day desc);
create index if not exists tender_scan_runs_rotation_recent on public.tender_scan_runs(created_at desc);
create index tender_regional_dispatch_workspace on public.tender_regional_dispatches(workspace_id,dispatch_day desc);
alter table public.tender_regional_rotation enable row level security;
alter table public.tender_regional_dispatches enable row level security;
revoke all on public.tender_regional_rotation,public.tender_regional_dispatches from public,anon,authenticated,service_role;
grant select,insert,update on public.tender_regional_rotation to service_role;
grant select,insert on public.tender_regional_dispatches to service_role;
create trigger tender_regional_rotation_touched before update on public.tender_regional_rotation for each row execute function public.set_updated_at();

create function public.tender_rotation_run_key(p_province text,p_window text,p_day date)
returns text language sql immutable strict set search_path=pg_catalog as $$
 select 'regional:'||p_province||':'||case when p_window='recent' then '' else p_window||':' end||to_char(p_day,'YYYY-MM-DD')
$$;
revoke all on function public.tender_rotation_run_key(text,text,date) from public,anon,authenticated;
grant execute on function public.tender_rotation_run_key(text,text,date) to service_role;

-- Candidate scope selection: least recently dispatched first, then explicit
-- profile ordering. Manual same-day scope claims are not dispatched again.
create function public.tender_rotation_scope(p_workspace uuid,p_day date)
returns table(province text,window_id text,run_key text) language sql stable security invoker set search_path=pg_catalog as $$
 select p.province,w.window_id,public.tender_rotation_run_key(p.province,w.window_id,p_day)
 from public.tender_regional_rotation s
 cross join lateral unnest(s.provinces) with ordinality p(province,pi)
 cross join lateral unnest(s.windows) with ordinality w(window_id,wi)
 left join lateral (select max(d.dispatch_day) as last_day from public.tender_regional_dispatches d where d.workspace_id=s.workspace_id and d.province=p.province and d.window_id=w.window_id) h on true
 where s.workspace_id=p_workspace and s.enabled
  and not exists(select 1 from public.tender_scan_runs r where r.workspace_id=s.workspace_id and r.run_key=public.tender_rotation_run_key(p.province,w.window_id,p_day))
 order by h.last_day nulls first,p.pi,w.wi limit 1
$$;
revoke all on function public.tender_rotation_scope(uuid,date) from public,anon,authenticated;
grant execute on function public.tender_rotation_scope(uuid,date) to service_role;

-- Preview pure database selection (not a reservation). The real claim below
-- re-checks using the real DB clock, global advisory lock and day uniqueness.
create function public.tender_rotation_candidate(p_at timestamptz)
returns table(workspace_id uuid,province text,window_id text,run_key text) language sql stable security invoker set search_path=pg_catalog as $$
 select s.workspace_id,c.province,c.window_id,c.run_key
 from public.tender_regional_rotation s join public.tender_settings t using(workspace_id)
 left join lateral (select max(d.dispatch_day) last_day from public.tender_regional_dispatches d where d.workspace_id=s.workspace_id) h on true
 cross join lateral public.tender_rotation_scope(s.workspace_id,(p_at at time zone 'Europe/Warsaw')::date) c
 where s.enabled and t.enabled and 'bzp'=any(t.sources)
   and (h.last_day is null or h.last_day+s.cadence_days<=(p_at at time zone 'Europe/Warsaw')::date)
   -- Additional automatic work yields to recent genuine scanner activity in any
   -- workspace. The ordinary/manual routes still use their existing claims.
   and not exists(select 1 from public.tender_scan_runs r where (r.created_at>p_at-interval '2 minutes' or (r.status='running' and r.created_at>p_at-interval '3 minutes')) and r.created_at<=p_at)
   and not exists(select 1 from public.tender_regional_dispatches d where d.dispatch_day=(p_at at time zone 'Europe/Warsaw')::date)
 order by h.last_day nulls first,s.workspace_id limit 1
$$;
revoke all on function public.tender_rotation_candidate(timestamptz) from public,anon,authenticated;
grant execute on function public.tender_rotation_candidate(timestamptz) to service_role;

create function public.claim_tender_rotation_dispatch()
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare v_now timestamptz; v_local timestamp; chosen record;
begin
 perform pg_advisory_xact_lock(hashtextextended('tenderloop-regional-rotation-global',0));
 v_now:=clock_timestamp(); v_local:=v_now at time zone 'Europe/Warsaw';
 if v_local::time<time '12:00' or v_local::time>=time '13:00' then return null; end if;
 select * into chosen from public.tender_rotation_candidate(v_now);
 if not found then return null; end if;
 -- Same lock as regional claims: short transaction only. Re-check cooldown
 -- after taking it, while the actual signed route independently claims again.
 perform pg_advisory_xact_lock(hashtextextended('tenderloop-scan-claim:'||chosen.workspace_id::text,0));
 if not exists(select 1 from public.tender_rotation_candidate(clock_timestamp()) c where c.workspace_id=chosen.workspace_id and c.run_key=chosen.run_key) then return null; end if;
 insert into public.tender_regional_dispatches(dispatch_day,workspace_id,province,window_id,run_key)
 values(v_local::date,chosen.workspace_id,chosen.province,chosen.window_id,chosen.run_key);
 return jsonb_build_object('workspaceId',chosen.workspace_id,'province',chosen.province,'window',chosen.window_id,'runKey',chosen.run_key,'day',v_local::date);
end $$;
revoke all on function public.claim_tender_rotation_dispatch() from public,anon,authenticated;
grant execute on function public.claim_tender_rotation_dispatch() to service_role;

create function public.read_tender_rotation(p_workspace uuid)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 with profile as (
  select coalesce(s.enabled,false) enabled,coalesce(s.provinces,'{}'::text[]) provinces,coalesce(s.windows,'{}'::text[]) windows,coalesce(s.cadence_days,1) cadence_days,
   coalesce(t.enabled and 'bzp'=any(t.sources),false) scanner_ready,
   (now() at time zone 'Europe/Warsaw')::date today,
   (now() at time zone 'Europe/Warsaw')::time local_time
  from (select p_workspace workspace_id) w left join public.tender_regional_rotation s using(workspace_id) left join public.tender_settings t using(workspace_id)
 ), last_dispatch as (
  select d.*,r.status scan_status,r.created_at scan_started,r.finished_at scan_finished
  from public.tender_regional_dispatches d left join public.tender_scan_runs r on r.workspace_id=d.workspace_id and r.run_key=d.run_key
  where d.workspace_id=p_workspace order by d.dispatch_day desc limit 1
 ), forecast as (
  select greatest(p.today + case when p.local_time>=time '13:00' or exists(select 1 from public.tender_regional_dispatches d where d.dispatch_day=p.today) then 1 else 0 end,
   coalesce((select dispatch_day from last_dispatch)+p.cadence_days,p.today)) earliest_day
  from profile p where p.enabled and p.scanner_ready
 ), next_scope as (
  select d.plan_day,c.* from forecast f cross join lateral (values(f.earliest_day),(f.earliest_day+1)) d(plan_day)
   cross join lateral public.tender_rotation_scope(p_workspace,d.plan_day) c order by d.plan_day limit 1
 ), coverage as (
  select p1.province,w.window_id,r.status,r.created_at,r.finished_at,r.summary->'publicationFrom' publication_from,r.summary->'publicationTo' publication_to,ok.finished_at last_ok_finished_at,ok.summary->'publicationFrom' last_ok_from,ok.summary->'publicationTo' last_ok_to
  from profile p cross join lateral unnest(p.provinces) p1(province) cross join lateral unnest(p.windows) w(window_id)
  left join lateral (
    select r.* from public.tender_scan_runs r where r.workspace_id=p_workspace
      and (case when w.window_id='recent' then r.run_key ~ ('^regional:'||p1.province||':[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       else r.run_key like ('regional:'||p1.province||':'||w.window_id||':%') end)
      order by r.created_at desc limit 1
  ) r on true
  left join lateral (
    select r.* from public.tender_scan_runs r where r.workspace_id=p_workspace and r.status='ok'
      and (case when w.window_id='recent' then r.run_key ~ ('^regional:'||p1.province||':[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       else r.run_key like ('regional:'||p1.province||':'||w.window_id||':%') end)
      order by r.created_at desc limit 1
  ) ok on true
 )
 select jsonb_build_object('settings',jsonb_build_object('enabled',p.enabled,'provinces',p.provinces,'windows',p.windows,'cadence_days',p.cadence_days),
 'scannerReady',p.scanner_ready,'effectiveEnabled',p.enabled and p.scanner_ready,'hourWarsaw',12,
 'lastDispatch',(select to_jsonb(d)-'workspace_id' from last_dispatch d),
 'nextPlanned',(select jsonb_build_object('day',c.plan_day,'province',c.province,'window',c.window_id,'runKey',c.run_key) from next_scope c),
 'coverage',coalesce((select jsonb_agg(to_jsonb(c) order by c.province,c.window_id) from coverage c),'[]'::jsonb))
 from profile p
$$;
revoke all on function public.read_tender_rotation(uuid) from public,anon,authenticated;
grant execute on function public.read_tender_rotation(uuid) to service_role;
