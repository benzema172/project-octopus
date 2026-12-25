-- Explicit original CPV snapshot; existing/uncertain rows remain NULL. No external scan.
alter table public.tender_cases add column original_cpv_codes text[];
alter table public.tender_cases add constraint tender_original_cpv_shape check (
 original_cpv_codes is null or (cardinality(original_cpv_codes) between 1 and 80 and array_position(original_cpv_codes,null) is null and array_to_string(original_cpv_codes,',') ~ '^[0-9]{8}(,[0-9]{8})*$'));
-- Per-user, per-workspace filters. Read/write only through authorized service API.
-- No interaction with the shared tender_settings/scanner configuration.
create table public.tender_favorite_filters(
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 revision integer not null check(revision>0),
 filters jsonb not null check(jsonb_typeof(filters)='array' and jsonb_array_length(filters)<=12 and octet_length(filters::text)<=20000),
 updated_at timestamptz not null default now(),
 primary key(workspace_id,user_id)
);
create index tender_favorite_filters_user_idx on public.tender_favorite_filters(user_id);
alter table public.tender_favorite_filters enable row level security;
revoke all on public.tender_favorite_filters from public,anon,authenticated,service_role;
grant select,insert,update on public.tender_favorite_filters to service_role;
create function public.save_tender_favorite_filters(p_workspace uuid,p_user uuid,p_expected_revision integer,p_filters jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare result jsonb;
begin
 if p_expected_revision is null or p_expected_revision<0 or p_expected_revision>=2147483647 or p_filters is null or jsonb_typeof(p_filters)<>'array' or jsonb_array_length(p_filters)>12 or octet_length(p_filters::text)>20000 then
  raise exception 'invalid personal filters';
 end if;
 if p_expected_revision=0 then
  insert into public.tender_favorite_filters(workspace_id,user_id,revision,filters)
   values(p_workspace,p_user,1,p_filters) on conflict(workspace_id,user_id) do nothing
   returning jsonb_build_object('revision',revision,'filters',filters) into result;
 else
  update public.tender_favorite_filters set revision=revision+1,filters=p_filters,updated_at=now()
   where workspace_id=p_workspace and user_id=p_user and revision=p_expected_revision
   returning jsonb_build_object('revision',revision,'filters',filters) into result;
 end if;
 return result;
end;
$$;
revoke all on function public.save_tender_favorite_filters(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_tender_favorite_filters(uuid,uuid,integer,jsonb) to service_role;

create function public.read_tender_index_filtered(p_workspace uuid,p_phase text,p_deadline text,p_location text,p_query text,
  p_lat double precision,p_lon double precision,p_radius numeric,p_as_of timestamptz,p_limit integer,
  p_after_created timestamptz,p_after_id uuid,p_map boolean,p_cpv text,p_wadium text)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 with classified as materialized (
  select c.id,c.created_at,c.status,
   (c.location_review_status<>'area' and coalesce(jsonb_array_length(c.worksite_set->'points')+jsonb_array_length(c.worksite_set->'unresolved')>1 or (c.worksite_set->>'expected_count')::integer>1,false)) multi_site,
   coalesce(c.worksite_set->>'completeness'='partial',false) partial_site,
   (c.latitude is not null and c.longitude is not null and abs(c.latitude)<=85.05112878 or coalesce(jsonb_array_length(c.worksite_set->'points'),0)>0) mappable,
   case when c.offer_deadline is null then 'unknown' when c.offer_deadline>p_as_of then 'open' else 'expired' end deadline_bucket,
   public.tender_index_location(c.latitude,c.longitude,c.location_accuracy_km,c.worksite_set,p_lat,p_lon,p_radius) location_bucket,
   (p_phase='all' or (p_phase='active' and c.status not in ('rejected','archived')) or
      (p_phase='participating' and c.status in ('formal','detailed','priced','submitted')) or
      (p_phase='notParticipating' and c.status in ('new','observed','rejected','archived')) or p_phase=c.status) phase_match,
   public.tender_intent_reason(p_workspace,c.id,p_as_of,p_query,c.title,c.reference,c.buyer,c.work_location) search_reason,
   (case when p_cpv='' then true when p_cpv='unknown' then c.original_cpv_codes is null or c.source_revision_published_at is not null
     when p_cpv ~ '^[0-9]{2,8}$' then c.source_revision_published_at is null and exists(select 1 from unnest(c.original_cpv_codes) k where k like p_cpv||'%') else false end)
   and (case p_wadium when 'all' then true when 'unknown' then c.wadium is null when 'zero' then c.wadium=0 when 'positive' then c.wadium>0 else false end) extra_match
  from public.tender_cases c where c.workspace_id=p_workspace and c.created_at<=p_as_of
 ), filters as materialized (
  select *, (search_reason is not null and coalesce(extra_match,false)) text_match, (p_deadline='all' or deadline_bucket=p_deadline) deadline_match,
   (p_location='all' or (p_location='local' and location_bucket in ('inside','borderline','mixed')) or location_bucket=p_location or (p_location='partial' and partial_site) or (p_location='multi' and multi_site)) location_match
  from classified
 ), selected as materialized (
  select id,created_at,location_bucket,deadline_bucket,mappable,search_reason,case when p_map and location_bucket in ('inside','borderline','mixed') then 0 else 1 end priority from filters where phase_match and deadline_match and text_match and location_match
 ), ids as (
  select * from selected where (not p_map or mappable) and (p_after_created is null or (created_at,id)<(p_after_created,p_after_id))
   order by priority,created_at desc,id desc limit (least(greatest(p_limit,1),case when p_map then 250 else 100 end)+1)
 ), page as (
  select i.id,i.created_at,i.priority,case when p_map then jsonb_build_object(
   'id',c.id,'title',c.title,'work_location',c.work_location,'latitude',c.latitude,'longitude',c.longitude,'location_accuracy_km',c.location_accuracy_km,
   'worksite_set',c.worksite_set,'status',c.status,'offer_deadline',c.offer_deadline,'created_at',c.created_at,
   'location_review_source',c.location_review_source,'location_review_status',c.location_review_status,'location_review_reason',c.location_review_reason,'location_review_checked_at',c.location_review_checked_at,
   'value_pln',c.value_pln,'value_basis',c.value_basis,'value_kind',c.value_kind,'value_source_url',c.value_source_url,
   'value_evidence',c.value_evidence,'value_recorded_at',c.value_recorded_at)
   else to_jsonb(c)-array['notes','formal_checklist'] end || jsonb_build_object('location_bucket',i.location_bucket,'deadline_bucket',i.deadline_bucket,'search_reason',nullif(i.search_reason,'')) item
  from ids i join public.tender_cases c on c.id=i.id and c.workspace_id=p_workspace
 )
 select jsonb_build_object(
  'tenders',coalesce((select jsonb_agg(item order by priority,created_at desc,id desc) from page),'[]'::jsonb),
  'total',(select count(*) from selected),
  'workspaceTotal',(select count(*) from classified),
  'mapTotal',(select count(*) from selected where mappable),
  'phaseCounts',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from filters where text_match and deadline_match and location_match group by status) s),'{}'::jsonb),
  'locationCounts',coalesce((select jsonb_object_agg(location_bucket,n) from (select location_bucket,count(*) n from filters where text_match and phase_match and deadline_match group by location_bucket) s),'{}'::jsonb),
  'worksiteSubsetCounts',(select jsonb_build_object('partial',count(*) filter(where partial_site),'multi',count(*) filter(where multi_site)) from filters where text_match and phase_match and deadline_match),
  'deadlineCounts',coalesce((select jsonb_object_agg(deadline_bucket,n) from (select deadline_bucket,count(*) n from filters where text_match and phase_match and location_match group by deadline_bucket) s),'{}'::jsonb))
$$;
revoke all on function public.read_tender_index_filtered(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean,text,text) from public,anon,authenticated;
grant execute on function public.read_tender_index_filtered(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean,text,text) to service_role;
