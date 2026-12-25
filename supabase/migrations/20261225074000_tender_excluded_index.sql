-- Read-only personal exclusion view. Only new cases can be hidden; no case is changed.
create function public.read_tender_index_excluded(p_workspace uuid,p_phase text,p_deadline text,p_location text,p_query text,
  p_lat double precision,p_lon double precision,p_radius numeric,p_as_of timestamptz,p_limit integer,
  p_after_created timestamptz,p_after_id uuid,p_map boolean,p_cpv text,p_wadium text,p_exclusions jsonb)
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
   , case when c.status <> 'new' or p_exclusions->'exceptions' ? c.id::text then null
     when p_exclusions->'ids' ? c.id::text then 'id:'||c.id::text
     else (select 'phrase:'||phrase from jsonb_array_elements_text(p_exclusions->'phrases') with ordinality r(phrase,ord)
       where strpos(' '||trim(regexp_replace(lower(translate(c.title,'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ','acelnoszzACELNOSZZ')),'[^a-z0-9]+',' ','g'))||' ',' '||phrase||' ')>0
       order by ord limit 1) end exclusion_reason
  from public.tender_cases c where c.workspace_id=p_workspace and c.created_at<=p_as_of
 ), filters as materialized (
  select *, (search_reason is not null and coalesce(extra_match,false)) text_match, (p_deadline='all' or deadline_bucket=p_deadline) deadline_match,
   (p_location='all' or (p_location='local' and location_bucket in ('inside','borderline','mixed')) or location_bucket=p_location or (p_location='partial' and partial_site) or (p_location='multi' and multi_site)) location_match
  from classified
 ), view_filters as materialized (
  select * from filters where case when p_exclusions->>'mode'='hidden' then exclusion_reason is not null else exclusion_reason is null end
 ), selected as materialized (
  select id,created_at,location_bucket,deadline_bucket,mappable,search_reason,exclusion_reason,case when p_map and location_bucket in ('inside','borderline','mixed') then 0 else 1 end priority from view_filters where phase_match and deadline_match and text_match and location_match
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
   else to_jsonb(c)-array['notes','formal_checklist'] end || jsonb_build_object('location_bucket',i.location_bucket,'deadline_bucket',i.deadline_bucket,'search_reason',nullif(i.search_reason,''),'exclusion_reason',i.exclusion_reason) item
  from ids i join public.tender_cases c on c.id=i.id and c.workspace_id=p_workspace
 )
 select jsonb_build_object(
  'tenders',coalesce((select jsonb_agg(item order by priority,created_at desc,id desc) from page),'[]'::jsonb),
  'total',(select count(*) from selected),
  'workspaceTotal',(select count(*) from classified),
  'excludedTotal',(select count(*) from filters where phase_match and deadline_match and text_match and location_match and exclusion_reason is not null),
  'mapTotal',(select count(*) from selected where mappable),
  'phaseCounts',coalesce((select jsonb_object_agg(status,n) from (select status,count(*) n from view_filters where text_match and deadline_match and location_match group by status) s),'{}'::jsonb),
  'locationCounts',coalesce((select jsonb_object_agg(location_bucket,n) from (select location_bucket,count(*) n from view_filters where text_match and phase_match and deadline_match group by location_bucket) s),'{}'::jsonb),
  'worksiteSubsetCounts',(select jsonb_build_object('partial',count(*) filter(where partial_site),'multi',count(*) filter(where multi_site)) from view_filters where text_match and phase_match and deadline_match),
  'deadlineCounts',coalesce((select jsonb_object_agg(deadline_bucket,n) from (select deadline_bucket,count(*) n from view_filters where text_match and phase_match and location_match group by deadline_bucket) s),'{}'::jsonb))
$$;
revoke all on function public.read_tender_index_excluded(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.read_tender_index_excluded(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean,text,text,jsonb) to service_role;
