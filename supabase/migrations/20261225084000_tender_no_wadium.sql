-- Source-confirmed queue: exact captured public BZP field 6.4, never a manually entered zero.
-- No data backfill or new source traffic; legacy records without the actual quote remain uncertain.
create function public.tender_no_wadium_evidence(c public.tender_cases,p_as_of timestamptz)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 select case when count(*)=1 then jsonb_agg(jsonb_build_object(
   'source',e.detail->>'source_url','notice',e.detail->>'notice_external_id',
   'quote',e.detail->'original_formal_evidence'->>'wadiumNoQuote',
   'published',e.detail->>'notice_published_at'))->0 else null end
 from public.tender_events e
 where c.source='bzp' and c.external_id ~ '^[0-9]{4}/BZP [0-9]{8}/01$'
   and c.revision_key is null and c.source_revision_published_at is null
   and (c.wadium is null or c.wadium=0) and c.published_at<=p_as_of
   and e.workspace_id=c.workspace_id and e.tender_id=c.id and e.kind='source_added'
   and e.actor_id is null and e.created_at<=p_as_of and e.created_at>=c.created_at
   and e.detail->>'notice_external_id'=c.external_id
   and e.detail->>'notice_published_at'=to_char(c.published_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   and e.detail->>'source_url'=c.source_url
   and (c.source_url='https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/'||replace(replace(c.external_id,'/','%2F'),' ','%20')
     or c.source_url ~* '^https://ezamowienia[.]gov[.]pl/mo-client-board/bzp/notice-details/id/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$')
   and e.detail->'original_formal_evidence'->>'wadium'='no'
   and e.detail->'original_formal_evidence'->'wadiumAmount'='null'::jsonb
   and e.detail->'original_formal_evidence'->'wadiumQuote'='null'::jsonb
   and jsonb_typeof(e.detail->'original_formal_evidence'->'wadiumNoQuote')='string'
   and length(e.detail->'original_formal_evidence'->>'wadiumNoQuote')<=100
   and e.detail->'original_formal_evidence'->>'wadiumNoQuote' ~* '^Zamawiający wymaga (wniesienia )?wadium[[:space:]]*[:.]?[[:space:]]*Nie[.]?$'
   and not exists(select 1 from public.tender_events x where x.workspace_id=c.workspace_id and x.tender_id=c.id and
     (x.kind in ('source_change','clarification_logged') or (x.kind='source_added' and x.id<>e.id)))
$$;
revoke all on function public.tender_no_wadium_evidence(public.tender_cases,timestamptz) from public,anon,authenticated;
grant execute on function public.tender_no_wadium_evidence(public.tender_cases,timestamptz) to service_role;

create or replace function public.read_tender_index_filtered(p_workspace uuid,p_phase text,p_deadline text,p_location text,p_query text,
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
   evidence.wadium_no_evidence,
   (case when p_cpv='' then true when p_cpv='unknown' then c.original_cpv_codes is null or c.source_revision_published_at is not null
     when p_cpv ~ '^[0-9]{2,8}$' then c.source_revision_published_at is null and exists(select 1 from unnest(c.original_cpv_codes) k where k like p_cpv||'%') else false end)
   and (case p_wadium when 'all' then true when 'unknown' then c.wadium is null when 'confirmed_no' then evidence.wadium_no_evidence is not null when 'zero' then c.wadium=0 when 'positive' then c.wadium>0 else false end) extra_match
  from public.tender_cases c
  cross join lateral (select case when p_wadium='confirmed_no' then public.tender_no_wadium_evidence(c,p_as_of) else null end as wadium_no_evidence) evidence
  where c.workspace_id=p_workspace and c.created_at<=p_as_of
 ), filters as materialized (
  select *, (search_reason is not null and coalesce(extra_match,false)) text_match, (p_deadline='all' or deadline_bucket=p_deadline) deadline_match,
   (p_location='all' or (p_location='local' and location_bucket in ('inside','borderline','mixed')) or location_bucket=p_location or (p_location='partial' and partial_site) or (p_location='multi' and multi_site)) location_match
  from classified
 ), selected as materialized (
  select id,created_at,location_bucket,deadline_bucket,mappable,search_reason,wadium_no_evidence,case when p_map and location_bucket in ('inside','borderline','mixed') then 0 else 1 end priority from filters where phase_match and deadline_match and text_match and location_match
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
   else to_jsonb(c)-array['notes','formal_checklist'] end || jsonb_build_object('location_bucket',i.location_bucket,'deadline_bucket',i.deadline_bucket,'search_reason',nullif(i.search_reason,''),'wadium_no_evidence',i.wadium_no_evidence) item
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

create or replace function public.read_tender_index_excluded(p_workspace uuid,p_phase text,p_deadline text,p_location text,p_query text,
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
   evidence.wadium_no_evidence,
   (case when p_cpv='' then true when p_cpv='unknown' then c.original_cpv_codes is null or c.source_revision_published_at is not null
     when p_cpv ~ '^[0-9]{2,8}$' then c.source_revision_published_at is null and exists(select 1 from unnest(c.original_cpv_codes) k where k like p_cpv||'%') else false end)
   and (case p_wadium when 'all' then true when 'unknown' then c.wadium is null when 'confirmed_no' then evidence.wadium_no_evidence is not null when 'zero' then c.wadium=0 when 'positive' then c.wadium>0 else false end) extra_match
   , case when c.status <> 'new' or p_exclusions->'exceptions' ? c.id::text then null
     when p_exclusions->'ids' ? c.id::text then 'id:'||c.id::text
     else (select 'phrase:'||phrase from jsonb_array_elements_text(p_exclusions->'phrases') with ordinality r(phrase,ord)
       where strpos(' '||trim(regexp_replace(lower(translate(c.title,'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ','acelnoszzACELNOSZZ')),'[^a-z0-9]+',' ','g'))||' ',' '||phrase||' ')>0
       order by ord limit 1) end exclusion_reason
  from public.tender_cases c
  cross join lateral (select case when p_wadium='confirmed_no' then public.tender_no_wadium_evidence(c,p_as_of) else null end as wadium_no_evidence) evidence
  where c.workspace_id=p_workspace and c.created_at<=p_as_of
 ), filters as materialized (
  select *, (search_reason is not null and coalesce(extra_match,false)) text_match, (p_deadline='all' or deadline_bucket=p_deadline) deadline_match,
   (p_location='all' or (p_location='local' and location_bucket in ('inside','borderline','mixed')) or location_bucket=p_location or (p_location='partial' and partial_site) or (p_location='multi' and multi_site)) location_match
  from classified
 ), view_filters as materialized (
  select * from filters where case when p_exclusions->>'mode'='hidden' then exclusion_reason is not null else exclusion_reason is null end
 ), selected as materialized (
  select id,created_at,location_bucket,deadline_bucket,mappable,search_reason,wadium_no_evidence,exclusion_reason,case when p_map and location_bucket in ('inside','borderline','mixed') then 0 else 1 end priority from view_filters where phase_match and deadline_match and text_match and location_match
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
   else to_jsonb(c)-array['notes','formal_checklist'] end || jsonb_build_object('location_bucket',i.location_bucket,'deadline_bucket',i.deadline_bucket,'search_reason',nullif(i.search_reason,''),'wadium_no_evidence',i.wadium_no_evidence,'exclusion_reason',i.exclusion_reason) item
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
