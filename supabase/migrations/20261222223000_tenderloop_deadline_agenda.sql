-- Optional bounded deadline list; exact dates from case fields only. Requires
-- V9 worksites and V10 location helper, no duplicate event-derived dates.
create function public.read_tender_agenda(p_workspace uuid,p_phase text,p_location text,p_query text,
 p_lat double precision,p_lon double precision,p_radius numeric,p_as_of timestamptz,p_from timestamptz,p_to timestamptz,
 p_kind text,p_past boolean,p_limit integer,p_after_at timestamptz,p_after_id uuid,p_after_kind text)
returns jsonb language sql stable security invoker set search_path=pg_catalog as $$
 with cases as materialized (
  select c.id,c.title,c.status,c.offer_deadline,c.questions_deadline,c.site_visit_at,
    public.tender_index_location(c.latitude,c.longitude,c.location_accuracy_km,c.worksite_set,p_lat,p_lon,p_radius) location_bucket,
    (c.location_review_status<>'area' and coalesce(jsonb_array_length(c.worksite_set->'points')+jsonb_array_length(c.worksite_set->'unresolved')>1 or (c.worksite_set->>'expected_count')::integer>1,false)) multi_site,
    coalesce(c.worksite_set->>'completeness'='partial',false) partial_site
  from public.tender_cases c where c.workspace_id=p_workspace and c.created_at<=p_as_of
   and (p_phase='all' or (p_phase='active' and c.status not in ('rejected','archived')) or
      (p_phase='participating' and c.status in ('formal','detailed','priced','submitted')) or
      (p_phase='notParticipating' and c.status in ('new','observed','rejected','archived')) or p_phase=c.status)
   and (p_query='' or strpos(lower(concat_ws(' ',c.title,c.reference,c.buyer,c.work_location)),lower(p_query))>0)
   and ((c.offer_deadline>p_from and c.offer_deadline<=p_to) or(c.questions_deadline>p_from and c.questions_deadline<=p_to) or(c.site_visit_at>p_from and c.site_visit_at<=p_to))
 ), dates as materialized (
  select c.id,c.title,c.status,c.location_bucket,d.kind,d.at from cases c
    cross join lateral (values('offer',c.offer_deadline),('questions',c.questions_deadline),('visit',c.site_visit_at)) d(kind,at)
   where d.at>p_from and d.at<=p_to
    and (p_location='all' or (p_location='local' and c.location_bucket in ('inside','borderline','mixed')) or c.location_bucket=p_location
      or (p_location='partial' and c.partial_site) or(p_location='multi' and c.multi_site))
 ), selected as materialized (
  select * from dates where p_kind='all' or kind=p_kind
 ), page as (
  select * from selected where p_after_at is null or
   (not p_past and (at,id,kind)>(p_after_at,p_after_id,p_after_kind)) or
   (p_past and (at,id,kind)<(p_after_at,p_after_id,p_after_kind))
  order by case when not p_past then at end asc,case when p_past then at end desc,
   case when not p_past then id end asc,case when p_past then id end desc,
   case when not p_past then kind end asc,case when p_past then kind end desc
  limit (least(greatest(p_limit,1),100)+1)
 )
 select jsonb_build_object(
   'deadlines',coalesce((select jsonb_agg(jsonb_build_object('tenderId',id,'title',title,'status',status,'kind',kind,'at',at,'location_bucket',location_bucket)
     order by case when not p_past then at end asc,case when p_past then at end desc,
      case when not p_past then id end asc,case when p_past then id end desc,
      case when not p_past then kind end asc,case when p_past then kind end desc) from page),'[]'::jsonb),
   'total',(select count(*) from selected),'caseTotal',(select count(distinct id) from selected),
   'kindCounts',(select jsonb_build_object('offer',count(*) filter(where kind='offer'),'questions',count(*) filter(where kind='questions'),'visit',count(*) filter(where kind='visit')) from dates))
$$;
revoke all on function public.read_tender_agenda(uuid,text,text,text,double precision,double precision,numeric,timestamptz,timestamptz,timestamptz,text,boolean,integer,timestamptz,uuid,text) from public,anon,authenticated;
grant execute on function public.read_tender_agenda(uuid,text,text,text,double precision,double precision,numeric,timestamptz,timestamptz,timestamptz,text,boolean,integer,timestamptz,uuid,text) to service_role;
