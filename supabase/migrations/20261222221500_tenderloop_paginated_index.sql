-- Requires 20261222220000_tenderloop_multiple_worksites.sql. This opt-in index
-- never changes the legacy GET contract; workspace is authenticated before RPC.
create index tender_cases_created_cursor on public.tender_cases(workspace_id,created_at desc,id desc);

create function public.tender_index_point_bucket(p_lat double precision,p_lon double precision,p_center_lat double precision,p_center_lon double precision,p_radius numeric,p_accuracy numeric)
returns text language sql immutable set search_path=pg_catalog as $$
 select case when p_lat is null or p_lon is null or abs(p_lat)>85.05112878 or abs(p_lon)>180 then 'unknown'
             when d>p_radius+a then 'outside'
             when a>0 and d+a>=p_radius then 'borderline'
             else 'inside' end
 from (select round((6371*2*asin(sqrt(least(1,power(sin(radians(p_lat-p_center_lat)/2),2)+cos(radians(p_center_lat))*cos(radians(p_lat))*power(sin(radians(p_lon-p_center_lon)/2),2)))))::numeric,2) d,
              greatest(0,coalesce(p_accuracy,2)) a) q
$$;
revoke all on function public.tender_index_point_bucket(double precision,double precision,double precision,double precision,numeric,numeric) from public,anon,authenticated;
grant execute on function public.tender_index_point_bucket(double precision,double precision,double precision,double precision,numeric,numeric) to service_role;

create function public.tender_index_location(p_lat double precision,p_lon double precision,p_accuracy numeric,p_set jsonb,p_center_lat double precision,p_center_lon double precision,p_radius numeric)
returns text language sql immutable set search_path=pg_catalog as $$
 select case when p_set is null then public.tender_index_point_bucket(p_lat,p_lon,p_center_lat,p_center_lon,p_radius,p_accuracy)
             when p_set->>'completeness'<>'complete' then 'unknown'
             else (select case when bool_or(bucket='unknown') or count(*)=0 then 'unknown'
                               when bool_or(bucket='inside') and bool_or(bucket='outside') then 'mixed'
                               when bool_or(bucket='borderline') then 'borderline'
                               when bool_and(bucket='inside') then 'inside'
                               when bool_and(bucket='outside') then 'outside' else 'unknown' end
                    from (select public.tender_index_point_bucket((p->>'latitude')::double precision,(p->>'longitude')::double precision,p_center_lat,p_center_lon,p_radius,(p->>'accuracy_km')::numeric) bucket
                          from jsonb_array_elements(p_set->'points') p) sites) end
$$;
revoke all on function public.tender_index_location(double precision,double precision,numeric,jsonb,double precision,double precision,numeric) from public,anon,authenticated;
grant execute on function public.tender_index_location(double precision,double precision,numeric,jsonb,double precision,double precision,numeric) to service_role;

create function public.read_tender_index(p_workspace uuid,p_phase text,p_deadline text,p_location text,p_query text,
  p_lat double precision,p_lon double precision,p_radius numeric,p_as_of timestamptz,p_limit integer,
  p_after_created timestamptz,p_after_id uuid,p_map boolean)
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
   (p_query='' or strpos(lower(concat_ws(' ',c.title,c.reference,c.buyer,c.work_location)),lower(p_query))>0) text_match
  from public.tender_cases c where c.workspace_id=p_workspace and c.created_at<=p_as_of
 ), filters as materialized (
  select *, (p_deadline='all' or deadline_bucket=p_deadline) deadline_match,
   (p_location='all' or (p_location='local' and location_bucket in ('inside','borderline','mixed')) or location_bucket=p_location or (p_location='partial' and partial_site) or (p_location='multi' and multi_site)) location_match
  from classified
 ), selected as materialized (
  select id,created_at,location_bucket,deadline_bucket,mappable,case when p_map and location_bucket in ('inside','borderline','mixed') then 0 else 1 end priority from filters where phase_match and deadline_match and text_match and location_match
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
   else to_jsonb(c)-array['notes','formal_checklist'] end || jsonb_build_object('location_bucket',i.location_bucket,'deadline_bucket',i.deadline_bucket) item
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
revoke all on function public.read_tender_index(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean) from public,anon,authenticated;
grant execute on function public.read_tender_index(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean) to service_role;
