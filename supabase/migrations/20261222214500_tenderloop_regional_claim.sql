-- Serialize regional claims in one workspace, including distinct date slices.
-- No additional scan rows are written on a duplicate, a cooldown, or a scheduler window.
-- Existing daily/manual/repair keys and their normal insertion behavior remain unchanged.
create function public.lock_tender_scan_workspace()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenderloop-scan-claim:' || new.workspace_id::text,0));
  return new;
end;
$$;
revoke all on function public.lock_tender_scan_workspace() from public,anon,authenticated;
grant execute on function public.lock_tender_scan_workspace() to service_role;
create trigger tender_scan_workspace_claim_lock before insert on public.tender_scan_runs
for each row execute function public.lock_tender_scan_workspace();

create function public.claim_tender_regional_scan(p_workspace_id uuid,p_province text,p_window text,p_day date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz;
  v_local timestamp;
  v_run_key text;
  v_existing public.tender_scan_runs%rowtype;
  v_id uuid;
begin
  if p_workspace_id is null or p_day is null or p_province is null or p_window is null or
    p_province not in ('PL02','PL04','PL06','PL08','PL10','PL12','PL14','PL16','PL18','PL20','PL22','PL24','PL26','PL28','PL30','PL32') or
    p_window not in ('recent','d15-22','d23-30','d31-40','d41-50','d51-60') then
    raise exception 'Invalid regional claim scope' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tenderloop-scan-claim:' || p_workspace_id::text,0));
  v_now := pg_catalog.clock_timestamp();
  v_local := v_now at time zone 'Europe/Warsaw';
  -- Today and the existing daily scan are determined in Warsaw time.
  if p_day<>v_local::date then
    return pg_catalog.jsonb_build_object('state','day_mismatch');
  end if;
  v_run_key := case when p_window='recent' then 'regional:' || p_province || ':' || pg_catalog.to_char(p_day,'YYYY-MM-DD')
    else 'regional:' || p_province || ':' || p_window || ':' || pg_catalog.to_char(p_day,'YYYY-MM-DD') end;
  select * into v_existing from public.tender_scan_runs r where r.workspace_id=p_workspace_id and r.run_key=v_run_key;
  if found then
    return pg_catalog.jsonb_build_object('state','duplicate','run_key',v_run_key,'id',v_existing.id,'status',v_existing.status,'summary',v_existing.summary);
  end if;
  -- Guard the ordinary daily run's provider slot, including the two-minute buffer.
  if v_local::time>=time '19:58' and v_local::time<time '21:00' then
    return pg_catalog.jsonb_build_object('state','daily_window');
  end if;
  if exists(select 1 from public.tender_scan_runs r where r.workspace_id=p_workspace_id and r.created_at>v_now-interval '2 minutes') then
    return pg_catalog.jsonb_build_object('state','provider_cooldown');
  end if;
  insert into public.tender_scan_runs(workspace_id,run_key,status,created_at)
  values(p_workspace_id,v_run_key,'running',v_now) returning id into v_id;
  return pg_catalog.jsonb_build_object('state','claimed','run_key',v_run_key,'id',v_id);
end;
$$;
revoke all on function public.claim_tender_regional_scan(uuid,text,text,date) from public,anon,authenticated;
grant execute on function public.claim_tender_regional_scan(uuid,text,text,date) to service_role;
