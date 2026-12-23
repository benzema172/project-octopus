-- Opt-in global cache of public Open Nexus CSV metadata only. No schedule,
-- tenant-case creation, source enum change, raw CSV or private contact fields.
create table if not exists public.tender_open_nexus_capture_config (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  changed_at timestamptz not null default clock_timestamp()
);
insert into public.tender_open_nexus_capture_config(singleton) values(true) on conflict do nothing;
create table if not exists public.tender_open_nexus_capture_hours (
  window_start timestamptz primary key check(window_start=date_trunc('hour',window_start,'UTC')),
  claim_token uuid not null default gen_random_uuid(),
  claimed_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  status text not null default 'running' check(status in ('running','ok','partial','error','cancelled')),
  freshness text check(freshness in ('verified','unknown','stale')),
  source_modified_at timestamptz,
  check(freshness is distinct from 'verified' or (source_modified_at is not null and source_modified_at>=window_start+interval '55 minutes' and source_modified_at<=claimed_at)),
  row_count integer not null default 0 check(row_count between 0 and 2000),
  accepted_count integer not null default 0 check(accepted_count between 0 and 2000),
  rejected_count integer not null default 0 check(rejected_count between 0 and 2000),
  duplicate_count integer not null default 0 check(duplicate_count between 0 and 2000),
  check((status='running')=(finished_at is null)),
  check(row_count=accepted_count+rejected_count+duplicate_count),
  check(accepted_count=0 or freshness='verified')
);
create table if not exists public.tender_open_nexus_public_notices (
  window_start timestamptz not null references public.tender_open_nexus_capture_hours(window_start) on delete cascade,
  external_id text not null check(external_id ~ '^[0-9]{1,15}$'),
  source_url text not null check(source_url='https://platformazakupowa.pl/transakcja/'||external_id),
  source_attribution text not null default 'Źródło: platformazakupowa.pl; składanie ofert odbywa się na platformie.' check(source_attribution='Źródło: platformazakupowa.pl; składanie ofert odbywa się na platformie.'),
  title text not null check(length(title) between 1 and 1000),
  buyer text not null check(length(buyer)<=500),
  procedure_start_at timestamptz not null,
  offer_deadline timestamptz not null check(offer_deadline>=procedure_start_at),
  observed_at timestamptz not null,
  work_location text check(length(work_location)<=500),
  latitude double precision check(latitude between -90 and 90),
  longitude double precision check(longitude between -180 and 180),
  location_accuracy_km double precision check(location_accuracy_km>0 and location_accuracy_km<=150),
  location_review_status text not null check(location_review_status in ('pending','located','ambiguous','multi_site','area','missing','provider_error')),
  location_review_source text check(location_review_source in ('tytuł ogłoszenia','opis przedmiotu zamówienia','miejsce wskazane w ogłoszeniu')),
  location_simc text check(location_simc ~ '^[0-9]{7}$'),
  has_complex_worksites boolean not null default false,
  check((latitude is null)=(longitude is null) and (latitude is null)=(location_accuracy_km is null)),
  check(not has_complex_worksites or latitude is null),
  check(latitude is null or (location_simc is not null and location_review_source is not null and location_review_status='located')),
  check(location_review_status='located' or latitude is null),
  primary key(window_start,external_id)
);
create index if not exists tender_open_nexus_public_notice_id_idx on public.tender_open_nexus_public_notices(external_id,window_start desc);
alter table public.tender_open_nexus_capture_config enable row level security;
alter table public.tender_open_nexus_capture_hours enable row level security;
alter table public.tender_open_nexus_public_notices enable row level security;
revoke all on public.tender_open_nexus_capture_config,public.tender_open_nexus_capture_hours,public.tender_open_nexus_public_notices from public,anon,authenticated,service_role;
grant select on public.tender_open_nexus_public_notices to service_role;
-- Token/config bookkeeping is reachable only through narrowly scoped RPCs.

create or replace function public.set_tender_open_nexus_capture_enabled(p_enabled boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_enabled is null then raise exception 'Missing explicit enable decision' using errcode='22023'; end if;
  update public.tender_open_nexus_capture_config set enabled=p_enabled,changed_at=clock_timestamp() where singleton and enabled is distinct from p_enabled;
  return p_enabled;
end $$;

create or replace function public.prune_tender_open_nexus_expired(p_limit integer default 24) returns integer language plpgsql security definer set search_path='' as $$
declare v_deleted integer; v_start timestamptz:=date_trunc('hour',clock_timestamp(),'UTC')-interval '1 hour';
begin
  -- A separate bounded service-only maintenance action works even when OFF.
  delete from public.tender_open_nexus_capture_hours where window_start in (select window_start from public.tender_open_nexus_capture_hours where window_start<v_start-interval '14 days' order by window_start limit least(24,greatest(1,coalesce(p_limit,24))));
  get diagnostics v_deleted=row_count;
  return v_deleted;
end $$;

create or replace function public.claim_tender_open_nexus_hour() returns jsonb language plpgsql security definer set search_path='' as $$
declare v_now timestamptz:=clock_timestamp(); v_start timestamptz:=date_trunc('hour',v_now,'UTC')-interval '1 hour'; v_enabled boolean; v_existing public.tender_open_nexus_capture_hours; v_token uuid; v_previous timestamptz;
begin
  -- Lock config across claims/explicit disable, serialize global reservation.
  select enabled into v_enabled from public.tender_open_nexus_capture_config where singleton for update;
  if not coalesce(v_enabled,false) then return jsonb_build_object('state','disabled'); end if;
  -- Hard bounded retention: max 24 expired hours / 48,000 possible rows.
  perform public.prune_tender_open_nexus_expired(24);
  select * into v_existing from public.tender_open_nexus_capture_hours where window_start=v_start;
  if found then return jsonb_build_object('state','duplicate','windowStart',v_start,'status',v_existing.status); end if;
  select max(window_start) into v_previous from public.tender_open_nexus_capture_hours where window_start<v_start and freshness='verified' and status in ('ok','partial');
  insert into public.tender_open_nexus_capture_hours(window_start) values(v_start) returning claim_token into v_token;
  return jsonb_build_object('state','claimed','windowStart',v_start,'windowEnd',v_start+interval '1 hour','token',v_token,'previousWindowStart',v_previous,'now',v_now);
end $$;

create or replace function public.finish_tender_open_nexus_hour(p_window_start timestamptz,p_token uuid,p_status text,p_freshness text,p_source_modified_at timestamptz,p_row_count integer,p_rejected integer,p_duplicates integer,p_notices jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_hour public.tender_open_nexus_capture_hours; v_count integer; v_notice jsonb; v_now timestamptz:=clock_timestamp(); v_id text; v_config public.tender_open_nexus_capture_config;
begin
  select * into v_config from public.tender_open_nexus_capture_config where singleton for update;
  select * into v_hour from public.tender_open_nexus_capture_hours where window_start=p_window_start for update;
  if not found or p_token is null or p_token<>v_hour.claim_token then return jsonb_build_object('state','not_claimed'); end if;
  if v_hour.status<>'running' then return jsonb_build_object('state','duplicate','status',v_hour.status); end if;
  if not coalesce(v_config.enabled,false) or v_config.changed_at>v_hour.claimed_at then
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

create or replace function public.tender_open_nexus_coverage(p_hours integer default 24) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_end timestamptz:=date_trunc('hour',statement_timestamp(),'UTC'); v_hours integer:=least(336,greatest(1,coalesce(p_hours,24))); v_enabled boolean; v_rows jsonb;
begin
  select enabled into v_enabled from public.tender_open_nexus_capture_config where singleton;
  select coalesce(jsonb_agg(jsonb_build_object('windowStart',w,'windowEnd',w+interval '1 hour','state',case when h.window_start is null then 'not_captured' when h.status='running' and statement_timestamp()>h.claimed_at+interval '20 minutes' then 'abandoned' else h.status end,'freshness',h.freshness,'sourceModifiedAt',h.source_modified_at,'claimedAt',h.claimed_at,'finishedAt',h.finished_at,'rowCount',case when h.finished_at is not null then h.row_count else null end,'acceptedCount',case when h.finished_at is not null then h.accepted_count else null end) order by w desc),'[]'::jsonb) into v_rows
  from generate_series(v_end-v_hours*interval '1 hour',v_end-interval '1 hour',interval '1 hour') w left join public.tender_open_nexus_capture_hours h on h.window_start=w;
  return jsonb_build_object('enabled',coalesce(v_enabled,false),'schedulerInstalled',false,'retentionHours',336,'windows',v_rows);
end $$;

revoke all on function public.set_tender_open_nexus_capture_enabled(boolean),public.prune_tender_open_nexus_expired(integer),public.claim_tender_open_nexus_hour(),public.finish_tender_open_nexus_hour(timestamptz,uuid,text,text,timestamptz,integer,integer,integer,jsonb),public.tender_open_nexus_coverage(integer) from public,anon,authenticated;
grant execute on function public.set_tender_open_nexus_capture_enabled(boolean),public.prune_tender_open_nexus_expired(integer),public.claim_tender_open_nexus_hour(),public.finish_tender_open_nexus_hour(timestamptz,uuid,text,text,timestamptz,integer,integer,integer,jsonb),public.tender_open_nexus_coverage(integer) to service_role;
