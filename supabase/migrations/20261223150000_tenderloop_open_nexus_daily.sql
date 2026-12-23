-- Per-workspace opt-in to a single public CSV snapshot during the existing daily scan.
-- No global collector activation, no new job, no changes to other schedules or secrets.
alter table public.tender_settings add column open_nexus_daily_enabled boolean not null default false;
alter table public.tender_settings add column open_nexus_daily_changed_at timestamptz not null default clock_timestamp();
alter table public.tender_open_nexus_capture_hours add column daily_capture boolean not null default false;
alter table public.tender_open_nexus_capture_hours add column daily_workspace_id uuid references public.workspaces(id) on delete set null;
alter table public.tender_open_nexus_capture_hours add check(daily_capture or daily_workspace_id is null);
create index tender_open_nexus_daily_workspace_idx on public.tender_open_nexus_capture_hours(daily_workspace_id);

create function public.set_tender_open_nexus_daily(p_workspace uuid,p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_enabled is null then raise exception 'Missing explicit opt-in' using errcode='22023'; end if;
 -- Existing scanner profile required when enabling; never create one implicitly.
 if p_enabled and not exists(select 1 from public.tender_settings where workspace_id=p_workspace and enabled) then
   raise exception 'Enable saved daily scanner first' using errcode='22023'; end if;
 update public.tender_settings set open_nexus_daily_enabled=p_enabled,open_nexus_daily_changed_at=clock_timestamp()
 where workspace_id=p_workspace and open_nexus_daily_enabled is distinct from p_enabled;
 return exists(select 1 from public.tender_settings where workspace_id=p_workspace and open_nexus_daily_enabled);
end $$;
revoke all on function public.set_tender_open_nexus_daily(uuid,boolean) from public,anon,authenticated;
grant execute on function public.set_tender_open_nexus_daily(uuid,boolean) to service_role;

-- Internal clock-injection helper is owner-only; service callers cannot forge time.
create function public.claim_tender_open_nexus_daily_at(p_workspace uuid,p_run uuid,v_now timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_start timestamptz:=date_trunc('hour',v_now,'UTC')-interval '1 hour'; v_enabled boolean; v_existing public.tender_open_nexus_capture_hours; v_token uuid; v_previous timestamptz;
begin
 -- Require a real fresh daily run, existing workspace profile, explicit preference,
 -- and Warsaw 20:00–20:59. No regional, repair, manual or ad hoc activation path.
 if v_now is null or extract(hour from v_now at time zone 'Europe/Warsaw')<>20 then return jsonb_build_object('state','disabled'); end if;
 perform 1 from public.tender_open_nexus_capture_config where singleton for update;
 select enabled and open_nexus_daily_enabled into v_enabled from public.tender_settings where workspace_id=p_workspace for update;
 if not coalesce(v_enabled,false) then return jsonb_build_object('state','disabled'); end if;
 if not exists(select 1 from public.tender_scan_runs where workspace_id=p_workspace and id=p_run and status='running'
  and run_key='daily:'||to_char(v_now at time zone 'Europe/Warsaw','YYYY-MM-DD') and created_at<=v_now and created_at>v_now-interval '5 minutes') then
  return jsonb_build_object('state','disabled'); end if;
 perform public.prune_tender_open_nexus_expired(24);
 select * into v_existing from public.tender_open_nexus_capture_hours where window_start=v_start;
 if found then return jsonb_build_object('state','duplicate','windowStart',v_start,'status',v_existing.status); end if;
 select max(window_start) into v_previous from public.tender_open_nexus_capture_hours where window_start<v_start and freshness='verified' and status in ('ok','partial');
 insert into public.tender_open_nexus_capture_hours(window_start,daily_capture,daily_workspace_id) values(v_start,true,p_workspace) returning claim_token into v_token;
 return jsonb_build_object('state','claimed','windowStart',v_start,'windowEnd',v_start+interval '1 hour','token',v_token,'previousWindowStart',v_previous,'now',v_now);
end $$;
revoke all on function public.claim_tender_open_nexus_daily_at(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
create function public.claim_tender_open_nexus_daily(p_workspace uuid,p_run uuid) returns jsonb language sql security definer set search_path='' as $$
 select public.claim_tender_open_nexus_daily_at(p_workspace,p_run,clock_timestamp())
$$;
revoke all on function public.claim_tender_open_nexus_daily(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_tender_open_nexus_daily(uuid,uuid) to service_role;

-- Scope-aware finish retains old strict field, freshness, count and token checks.
create or replace function public.finish_tender_open_nexus_hour(p_window_start timestamptz,p_token uuid,p_status text,p_freshness text,p_source_modified_at timestamptz,p_row_count integer,p_rejected integer,p_duplicates integer,p_notices jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_hour public.tender_open_nexus_capture_hours; v_count integer; v_notice jsonb; v_now timestamptz:=clock_timestamp(); v_id text; v_config public.tender_open_nexus_capture_config; v_daily boolean; v_daily_changed timestamptz;
begin
  select * into v_config from public.tender_open_nexus_capture_config where singleton for update;
  select * into v_hour from public.tender_open_nexus_capture_hours where window_start=p_window_start for update;
  if not found or p_token is null or p_token<>v_hour.claim_token then return jsonb_build_object('state','not_claimed'); end if;
  if v_hour.status<>'running' then return jsonb_build_object('state','duplicate','status',v_hour.status); end if;
  if v_hour.daily_capture then
    select enabled and open_nexus_daily_enabled,open_nexus_daily_changed_at into v_daily,v_daily_changed from public.tender_settings where workspace_id=v_hour.daily_workspace_id for update;
  else
    v_daily:=v_config.enabled; v_daily_changed:=v_config.changed_at;
  end if;
  if not coalesce(v_daily,false) or v_daily_changed>v_hour.claimed_at then
    update public.tender_open_nexus_capture_hours set status='cancelled',freshness='unknown',finished_at=v_now where window_start=p_window_start;
    return jsonb_build_object('state','cancelled','status','cancelled');
  end if;
  if v_now>v_hour.claimed_at+interval '20 minutes' then return jsonb_build_object('state','abandoned'); end if;
  if p_status is null or p_status not in ('ok','partial','error') or p_freshness is null or p_freshness not in ('verified','unknown','stale') or p_notices is null or jsonb_typeof(p_notices)<>'array' or octet_length(p_notices::text)>4000000 then raise exception 'Invalid normalized capture result' using errcode='22023'; end if;
  if p_freshness='verified' and (p_source_modified_at is null or p_source_modified_at<p_window_start+interval '55 minutes' or p_source_modified_at>v_hour.claimed_at) then raise exception 'Source freshness not supported by timestamp' using errcode='22023'; end if;
  if p_freshness='unknown' and p_source_modified_at is not null then raise exception 'Unexpected source timestamp' using errcode='22023'; end if;
  v_count:=jsonb_array_length(p_notices);
  if p_row_count is null or p_rejected is null or p_duplicates is null or p_row_count not between 0 and 2000 or p_rejected<0 or p_duplicates<0 or v_count>2000 or p_row_count<>v_count+p_rejected+p_duplicates or (v_count>0 and (p_freshness<>'verified' or p_status='error')) or (p_status='ok' and (p_freshness<>'verified' or p_rejected>0)) then raise exception 'Invalid capture counts or freshness' using errcode='22023'; end if;
  for v_notice in select value from jsonb_array_elements(p_notices) loop
    if jsonb_typeof(v_notice)<>'object' or exists(select 1 from jsonb_object_keys(v_notice) k where k not in ('external_id','source_url','title','buyer','procedure_start_at','offer_deadline','work_location','latitude','longitude','location_accuracy_km','location_review_status','location_review_source','location_simc','has_complex_worksites')) then raise exception 'Non-whitelisted notice field' using errcode='22023'; end if;
    if exists(select 1 from jsonb_each(v_notice) kv where (kv.key in ('latitude','longitude','location_accuracy_km') and jsonb_typeof(kv.value) not in ('number','null')) or (kv.key='has_complex_worksites' and jsonb_typeof(kv.value)<>'boolean') or (kv.key not in ('latitude','longitude','location_accuracy_km','has_complex_worksites') and jsonb_typeof(kv.value) not in ('string','null'))) then raise exception 'Unexpected notice field type' using errcode='22023'; end if;
    v_id:=v_notice->>'external_id';
    if v_id is null or v_id !~ '^[0-9]{1,15}$' or v_notice->>'source_url' is distinct from ('https://platformazakupowa.pl/transakcja/'||v_id) or not (coalesce(v_notice->>'procedure_start_at','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$') or not (coalesce(v_notice->>'offer_deadline','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$') then raise exception 'Invalid notice identity or timestamp' using errcode='22023'; end if;
    insert into public.tender_open_nexus_public_notices(window_start,external_id,source_url,title,buyer,procedure_start_at,offer_deadline,observed_at,work_location,latitude,longitude,location_accuracy_km,location_review_status,location_review_source,location_simc,has_complex_worksites)
      values(p_window_start,v_id,v_notice->>'source_url',v_notice->>'title',v_notice->>'buyer',(v_notice->>'procedure_start_at')::timestamptz,(v_notice->>'offer_deadline')::timestamptz,v_now,v_notice->>'work_location',(v_notice->>'latitude')::double precision,(v_notice->>'longitude')::double precision,(v_notice->>'location_accuracy_km')::double precision,v_notice->>'location_review_status',v_notice->>'location_review_source',v_notice->>'location_simc',coalesce((v_notice->>'has_complex_worksites')::boolean,false));
  end loop;
  update public.tender_open_nexus_capture_hours set status=p_status,freshness=p_freshness,source_modified_at=p_source_modified_at,finished_at=v_now,row_count=p_row_count,accepted_count=v_count,rejected_count=p_rejected,duplicate_count=p_duplicates where window_start=p_window_start;
  return jsonb_build_object('state','finished','status',p_status,'accepted',v_count);
end $$;
