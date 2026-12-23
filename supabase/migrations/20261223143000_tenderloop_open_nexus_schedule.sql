-- Inert operator-controlled scheduling infrastructure, not a cron installer.
-- Daily BZP/TED and its key remain untouched; global CSV cache remains OFF.
alter table public.tender_open_nexus_capture_config add column if not exists last_dispatch_hour timestamptz;
alter table public.tender_open_nexus_capture_config add constraint tender_open_nexus_dispatch_hour_utc
 check(last_dispatch_hour is null or last_dispatch_hour=date_trunc('hour',last_dispatch_hour,'UTC'));

create or replace function public.claim_tender_open_nexus_dispatch_at(v_now timestamptz) returns boolean language plpgsql security definer set search_path='' as $$
declare v_hour timestamptz:=date_trunc('hour',v_now,'UTC'); v_config public.tender_open_nexus_capture_config;
begin
 -- Run at minute 05 UTC; allow delayed enqueue only through minute 10.
 if v_now is null or v_now < v_hour+interval '5 minutes' or v_now >= v_hour+interval '11 minutes' then return false; end if;
 select * into v_config from public.tender_open_nexus_capture_config where singleton for update;
 if not coalesce(v_config.enabled,false) or coalesce(v_config.last_dispatch_hour>=v_hour,false) then return false; end if;
 -- A manual signed execution may already have reserved the previous hour.
 if exists(select 1 from public.tender_open_nexus_capture_hours where window_start=v_hour-interval '1 hour') then return false; end if;
 update public.tender_open_nexus_capture_config set last_dispatch_hour=v_hour where singleton;
 return true;
end $$;
revoke all on function public.claim_tender_open_nexus_dispatch_at(timestamptz) from public,anon,authenticated,service_role;
create or replace function public.claim_tender_open_nexus_dispatch() returns boolean language sql security definer set search_path='' as $$
 select public.claim_tender_open_nexus_dispatch_at(clock_timestamp())
$$;
revoke all on function public.claim_tender_open_nexus_dispatch() from public,anon,authenticated;
grant execute on function public.claim_tender_open_nexus_dispatch() to service_role;

-- Read-only status, not proof the deployed endpoint or credentials are valid.
-- Optional managed extension is intentionally queried dynamically.
create or replace function public.tender_open_nexus_scheduler_status() returns text language plpgsql stable security definer set search_path='' as $$
declare v_status text;
begin
 if to_regclass('cron.job') is null then return 'missing'; end if;
 execute 'select case when bool_or(active) then ''active'' when count(*)>0 then ''inactive'' else ''missing'' end from cron.job where jobname=$1'
 into v_status using 'tenderloop-open-nexus-hourly';
 return coalesce(v_status,'unknown');
exception when insufficient_privilege or undefined_column or undefined_table then return 'unknown';
end $$;
revoke all on function public.tender_open_nexus_scheduler_status() from public,anon,authenticated;
grant execute on function public.tender_open_nexus_scheduler_status() to service_role;

-- Keep V14 coverage semantics intact; only report actual observed job state.
alter function public.tender_open_nexus_coverage(integer) rename to tender_open_nexus_coverage_base;
revoke all on function public.tender_open_nexus_coverage_base(integer) from public,anon,authenticated,service_role;
create function public.tender_open_nexus_coverage(p_hours integer default 24) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_coverage jsonb; v_status text;
begin
 v_coverage:=public.tender_open_nexus_coverage_base(p_hours);
 v_status:=public.tender_open_nexus_scheduler_status();
 return v_coverage || jsonb_build_object('schedulerInstalled',v_status in ('active','inactive'),'schedulerState',v_status);
end $$;
revoke all on function public.tender_open_nexus_coverage(integer) from public,anon,authenticated;
grant execute on function public.tender_open_nexus_coverage(integer) to service_role;
