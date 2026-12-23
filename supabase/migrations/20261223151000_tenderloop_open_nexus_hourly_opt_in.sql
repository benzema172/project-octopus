-- Hourly collection is justified only by at least one active company profile
-- with explicit consent. The former global enable bit cannot authorize GETs.
-- No cron job is installed, no credential is read or changed by this migration.
-- A previously granted daily-only consent must not silently expand to 24 calls.
alter table public.tender_settings add column open_nexus_hourly_enabled boolean not null default false;
alter table public.tender_settings add check(not open_nexus_hourly_enabled or open_nexus_daily_enabled);
alter table public.tender_open_nexus_capture_hours add column hourly_capture boolean not null default false;
alter table public.tender_open_nexus_capture_hours add check(not hourly_capture or daily_capture);
create index tender_open_nexus_opted_profiles_idx on public.tender_settings(workspace_id)
 where enabled and open_nexus_daily_enabled and open_nexus_hourly_enabled;


create function public.set_tender_open_nexus_hourly(p_workspace uuid,p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_enabled is null then raise exception 'Missing explicit opt-in' using errcode='22023'; end if;
 if p_enabled and not exists(select 1 from public.tender_settings where workspace_id=p_workspace and enabled) then
   raise exception 'Enable saved daily scanner first' using errcode='22023'; end if;
 update public.tender_settings set open_nexus_daily_enabled=p_enabled,open_nexus_hourly_enabled=p_enabled,open_nexus_daily_changed_at=clock_timestamp()
 where workspace_id=p_workspace and (open_nexus_daily_enabled is distinct from p_enabled or open_nexus_hourly_enabled is distinct from p_enabled);
 return exists(select 1 from public.tender_settings where workspace_id=p_workspace and open_nexus_hourly_enabled);
end $$;
revoke all on function public.set_tender_open_nexus_hourly(uuid,boolean) from public,anon,authenticated;
grant execute on function public.set_tender_open_nexus_hourly(uuid,boolean) to service_role;
-- Old daily-only setter may still revoke both, but cannot enable hourly.
create or replace function public.set_tender_open_nexus_daily(p_workspace uuid,p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_enabled is null then raise exception 'Missing explicit opt-in' using errcode='22023'; end if;
 if p_enabled and not exists(select 1 from public.tender_settings where workspace_id=p_workspace and enabled) then
   raise exception 'Enable saved daily scanner first' using errcode='22023'; end if;
 update public.tender_settings set open_nexus_daily_enabled=p_enabled,open_nexus_hourly_enabled=case when p_enabled then open_nexus_hourly_enabled else false end,open_nexus_daily_changed_at=clock_timestamp()
 where workspace_id=p_workspace and open_nexus_daily_enabled is distinct from p_enabled;
 return exists(select 1 from public.tender_settings where workspace_id=p_workspace and open_nexus_daily_enabled);
end $$;

create or replace function public.claim_tender_open_nexus_dispatch_at(v_now timestamptz) returns boolean language plpgsql security definer set search_path='' as $$
declare v_hour timestamptz:=date_trunc('hour',v_now,'UTC'); v_config public.tender_open_nexus_capture_config;
begin
 if v_now is null or v_now < v_hour+interval '5 minutes' or v_now >= v_hour+interval '11 minutes' then return false; end if;
 select * into v_config from public.tender_open_nexus_capture_config where singleton for update;
 if not found or coalesce(v_config.last_dispatch_hour>=v_hour,false) then return false; end if;
 if not exists(select 1 from public.tender_settings where enabled and open_nexus_daily_enabled and open_nexus_hourly_enabled) then return false; end if;
 if exists(select 1 from public.tender_open_nexus_capture_hours where window_start=v_hour-interval '1 hour') then return false; end if;
 update public.tender_open_nexus_capture_config set last_dispatch_hour=v_hour where singleton;
 return true;
end $$;
revoke all on function public.claim_tender_open_nexus_dispatch_at(timestamptz) from public,anon,authenticated,service_role;

create function public.claim_tender_open_nexus_hourly_at(v_now timestamptz) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_hour timestamptz:=date_trunc('hour',v_now,'UTC'); v_start timestamptz:=v_hour-interval '1 hour'; v_workspace uuid; v_existing public.tender_open_nexus_capture_hours; v_token uuid; v_previous timestamptz;
begin
 -- Signed delivery may be delayed by up to 5 minutes. The provider file is
 -- refreshed close to the hour; reject late or early ad-hoc dispatch.
 if v_now is null or v_now<v_hour+interval '5 minutes' or v_now>=v_hour+interval '16 minutes' then return jsonb_build_object('state','disabled'); end if;
 perform 1 from public.tender_open_nexus_capture_config where singleton for update;
 if not found then return jsonb_build_object('state','disabled'); end if;
 -- Snapshot one explicit, active authorizing company. Scope identity stays
 -- exclusively in the private ledger; neither provider nor HTTP response sees it.
 select workspace_id into v_workspace from public.tender_settings where enabled and open_nexus_daily_enabled and open_nexus_hourly_enabled order by workspace_id limit 1 for update;
 if not found then return jsonb_build_object('state','disabled'); end if;
 perform public.prune_tender_open_nexus_expired(24);
 select * into v_existing from public.tender_open_nexus_capture_hours where window_start=v_start;
 if found then return jsonb_build_object('state','duplicate','windowStart',v_start,'status',v_existing.status); end if;
 select max(window_start) into v_previous from public.tender_open_nexus_capture_hours where window_start<v_start and freshness='verified' and status in ('ok','partial');
 -- daily_capture marks all workspace-authorized captures, including hourly.
 -- Existing finish RPC rechecks that exact workspace's current opt-in and
 -- change timestamp under row lock, so revocation cancels the write.
 insert into public.tender_open_nexus_capture_hours(window_start,daily_capture,hourly_capture,daily_workspace_id) values(v_start,true,true,v_workspace) returning claim_token into v_token;
 return jsonb_build_object('state','claimed','windowStart',v_start,'windowEnd',v_hour,'token',v_token,'previousWindowStart',v_previous,'now',v_now);
end $$;
revoke all on function public.claim_tender_open_nexus_hourly_at(timestamptz) from public,anon,authenticated,service_role;

-- Existing signed route still calls the same RPC name; only the authorization
-- changes. Real DB time, no caller-controlled workspace, no global activation.
create or replace function public.claim_tender_open_nexus_hour() returns jsonb language sql security definer set search_path='' as $$
 select public.claim_tender_open_nexus_hourly_at(clock_timestamp())
$$;
revoke all on function public.claim_tender_open_nexus_hour() from public,anon,authenticated;
grant execute on function public.claim_tender_open_nexus_hour() to service_role;

-- Legacy bit is no longer a capture consent control. Existing ledger rows
-- remain readable. Preserve historical field but make new code disregard it.
revoke execute on function public.set_tender_open_nexus_capture_enabled(boolean) from service_role;
create or replace function public.tender_open_nexus_coverage(p_hours integer default 24) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_coverage jsonb; v_status text;
begin
 v_coverage:=public.tender_open_nexus_coverage_base(p_hours);
 v_status:=public.tender_open_nexus_scheduler_status();
 return v_coverage || jsonb_build_object('enabled',false,'workspaceOptInRequired',true,'schedulerInstalled',v_status in ('active','inactive'),'schedulerState',v_status);
end $$;

-- Strict finish validation also requires the specific hourly consent.
create or replace function public.finish_tender_open_nexus_hour(p_window_start timestamptz,p_token uuid,p_status text,p_freshness text,p_source_modified_at timestamptz,p_row_count integer,p_rejected integer,p_duplicates integer,p_notices jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_hour public.tender_open_nexus_capture_hours; v_count integer; v_notice jsonb; v_now timestamptz:=clock_timestamp(); v_id text; v_config public.tender_open_nexus_capture_config; v_daily boolean; v_daily_changed timestamptz;
begin
  select * into v_config from public.tender_open_nexus_capture_config where singleton for update;
  select * into v_hour from public.tender_open_nexus_capture_hours where window_start=p_window_start for update;
  if not found or p_token is null or p_token<>v_hour.claim_token then return jsonb_build_object('state','not_claimed'); end if;
  if v_hour.status<>'running' then return jsonb_build_object('state','duplicate','status',v_hour.status); end if;
  if v_hour.daily_capture then
    select enabled and open_nexus_daily_enabled and (not v_hour.hourly_capture or open_nexus_hourly_enabled),open_nexus_daily_changed_at into v_daily,v_daily_changed from public.tender_settings where workspace_id=v_hour.daily_workspace_id for update;
  else
    v_daily:=false; v_daily_changed:=v_config.changed_at;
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
