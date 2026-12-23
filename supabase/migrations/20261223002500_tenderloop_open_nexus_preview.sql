-- Read-only preview of cached, normalized public candidates. No source enum,
-- tenant imports, stage transitions, external calls or scheduler. Server must
-- authorize the workspace before invoking this service-only read RPC.
create index if not exists tender_cases_open_nexus_source_url_idx on public.tender_cases(workspace_id,source_url) where source_url ~ '^https://platformazakupowa[.]pl/transakcja/[0-9]{1,15}$';
create index if not exists tender_cases_open_nexus_procedure_url_idx on public.tender_cases(workspace_id,procedure_url) where procedure_url ~ '^https://platformazakupowa[.]pl/transakcja/[0-9]{1,15}$';

create or replace function public.read_tender_open_nexus_candidates(p_workspace uuid,p_limit integer default 100)
returns jsonb language sql stable security invoker set search_path='' as $$
 with profile as materialized(
   select s.center_lat,s.center_lon,s.radius_km,s.area_label from public.tender_settings s
   where s.workspace_id=p_workspace and s.radius_km between 1 and 150
     and s.center_lat between -85.05112878 and 85.05112878 and s.center_lon between -180 and 180
 ), bounds as (
   select statement_timestamp() as as_of,least(100,greatest(1,coalesce(p_limit,100))) as page_limit
 ), latest as materialized (
   -- De-duplicate before filtering deadlines. A newer closed candidate must
   -- not be silently replaced by its older open snapshot. Retention is applied
   -- logically here even if maintenance has not physically pruned old rows.
   select distinct on (n.external_id) n.external_id,n.window_start,n.offer_deadline,n.latitude,n.longitude,n.location_accuracy_km,n.location_review_status,n.location_review_source,n.location_simc,n.has_complex_worksites
   from public.tender_open_nexus_public_notices n cross join bounds b
   where exists(select 1 from profile)
     and n.window_start>=date_trunc('hour',b.as_of,'UTC')-interval '14 days 1 hour'
     and n.window_start<date_trunc('hour',b.as_of,'UTC') and n.observed_at<=b.as_of
   order by n.external_id,n.window_start desc
 ), distances as materialized (
   select n.*,p.radius_km,case when n.location_review_status='located' and not n.has_complex_worksites and n.location_simc is not null
          and n.location_review_source in ('tytuł ogłoszenia','opis przedmiotu zamówienia','miejsce wskazane w ogłoszeniu')
          and n.latitude between -85.05112878 and 85.05112878 and n.longitude between -180 and 180 and n.location_accuracy_km>0
     then round((6371*2*asin(sqrt(least(1,greatest(0,power(sin(radians(n.latitude-p.center_lat)/2),2)+cos(radians(p.center_lat))*cos(radians(n.latitude))*power(sin(radians(n.longitude-p.center_lon)/2),2))))))::numeric,2)
     else null end as distance_km
   from latest n cross join profile p cross join bounds b where n.offer_deadline>b.as_of
 ), classified as materialized (
   select d.*,case when distance_km is null then 'unknown'
     when distance_km>radius_km+location_accuracy_km then 'outside'
     when distance_km+location_accuracy_km>=radius_km then 'borderline'
     else 'inside' end as location_bucket
   from distances d
 ), selected as materialized (
   select c.* from classified c where c.location_bucket in ('inside','borderline')
   order by case location_bucket when 'inside' then 0 else 1 end,offer_deadline,external_id
   limit (select page_limit from bounds)
 ), candidates as (
   select n.external_id,n.offer_deadline,s.location_bucket,jsonb_build_object(
     'external_id',n.external_id,'title',n.title,'buyer',n.buyer,'source_url',n.source_url,
     'source_attribution',n.source_attribution,'offer_deadline',n.offer_deadline,'window_start',n.window_start,'observed_at',n.observed_at,
     'work_location',n.work_location,'latitude',n.latitude,'longitude',n.longitude,'location_accuracy_km',n.location_accuracy_km,
     'location_simc',n.location_simc,'location_review_source',n.location_review_source,'location_bucket',s.location_bucket,'distance_km',s.distance_km,
     'existing_match_count',matches.total,'existing_cases',matches.items) item
   from selected s join public.tender_open_nexus_public_notices n on n.external_id=s.external_id and n.window_start=s.window_start cross join lateral (
     -- Equality against the canonical provider link only, same workspace. No
     -- title/name similarity, no remote access, no implicit case creation.
     with matched as materialized (
       select c.id,c.title,c.status from public.tender_cases c where c.workspace_id=p_workspace
         and ((c.source_url=n.source_url and c.source_url ~ '^https://platformazakupowa[.]pl/transakcja/[0-9]{1,15}$') or (c.procedure_url=n.source_url and c.procedure_url ~ '^https://platformazakupowa[.]pl/transakcja/[0-9]{1,15}$'))
     ) select (select count(*) from matched) total,
       coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'status',status) order by id) from (select * from matched order by id limit 3) m),'[]'::jsonb) items
   ) matches
 ), counts as (
   select count(*) as active,count(*) filter(where location_bucket='inside') as inside,
     count(*) filter(where location_bucket='borderline') as borderline,count(*) filter(where location_bucket='outside') as outside,
     count(*) filter(where location_bucket='unknown') as unknown,count(*) filter(where location_bucket in ('inside','borderline')) as local
   from classified
 ) select jsonb_build_object(
   'state',case when exists(select 1 from profile) then 'ok' else 'profile_missing' end,
   'asOf',b.as_of,'limit',b.page_limit,'truncated',c.local>b.page_limit,
   'profile',(select jsonb_build_object('radiusKm',radius_km,'areaLabel',area_label) from profile),
   'sourceAttribution','Źródło: platformazakupowa.pl; składanie ofert odbywa się na platformie.',
   'industryCheck','not_verified',
   'counts',jsonb_build_object('active',c.active,'inside',c.inside,'borderline',c.borderline,'outside',c.outside,'unknown',c.unknown,'totalLocal',c.local),
   'candidates',coalesce((select jsonb_agg(item order by case location_bucket when 'inside' then 0 else 1 end,offer_deadline,external_id) from candidates),'[]'::jsonb))
 from counts c cross join bounds b
$$;
revoke all on function public.read_tender_open_nexus_candidates(uuid,integer) from public,anon,authenticated;
grant execute on function public.read_tender_open_nexus_candidates(uuid,integer) to service_role;
