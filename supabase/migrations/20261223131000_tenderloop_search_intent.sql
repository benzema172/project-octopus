-- Local Polish terminology expansion, not external AI/embedding retrieval. Scope:
-- case title and the latest 40 saved document excerpts, max 20k chars each.
create function public.tender_intent_normalize(v text) returns text language sql immutable set search_path=pg_catalog as $$
 select trim(regexp_replace(translate(lower(coalesce(v,'')),'ąćęłńóśźż','acelnoszz'),'[^a-z0-9]+',' ','g'))
$$;
revoke all on function public.tender_intent_normalize(text) from public,anon,authenticated;
grant execute on function public.tender_intent_normalize(text) to service_role;
create function public.tender_intent_reason(p_workspace uuid,p_case uuid,p_as_of timestamptz,p_query text,p_title text,p_reference text,p_buyer text,p_location text)
returns text language plpgsql stable security invoker set search_path=pg_catalog as $$
declare q text:=public.tender_intent_normalize(p_query); pattern text; doc record; normalized text;
begin
 if p_query='' then return ''; end if;
 if strpos(lower(concat_ws(' ',p_title,p_reference,p_buyer,p_location)),lower(p_query))>0 then return 'Dopasowanie dosłowne w danych ogłoszenia'; end if;
 if length(q)<3 or length(p_query)>100 then return null; end if;
 -- Preserve punctuation-sensitive identifiers: normalized search only for words.
 if p_query ~ '[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż ]' then return null; end if;
 if strpos(' '||public.tender_intent_normalize(concat_ws(' ',p_title,p_reference,p_buyer,p_location))||' ',' '||q||' ')>0 then return 'Dopasowanie bez polskich znaków w danych ogłoszenia'; end if;
 -- Explicit closed vocabulary. A compound query is never relaxed into OR.
 pattern:=case
 when q in ('wodociag','wodociagi','siec wodociagowa','przylacza wodne') then '(wodociag[a-z]*|siec[a-z]* wodn[a-z]*|przylacz[a-z]* wod[a-z]*)'
 when q in ('kanalizacja','kanalizacja sanitarna','siec kanalizacyjna','sanitarna') then '(kanalizacj[a-z]* (sanitar[a-z]*|sciek[a-z]*)|siec[a-z]* kanalizac[a-z]*|kolektor[a-z]* sanitarn[a-z]*|odprowadz[a-z]* sciek[a-z]*)'
 when q in ('wentylacja','hvac','klimatyzacja') then '(wentylacj[a-z]*|klimatyzacj[a-z]*|rekuperacj[a-z]*|centr[a-z]* wentylac[a-z]*)'
 when q in ('elektryka','instalacje elektryczne','elektroenergetyka') then '(instalacj[a-z]* elektryczn[a-z]*|elektroenergetyczn[a-z]*|rozdzielni[a-z]* elektryczn[a-z]*)'
 when q in ('roboty ziemne','wykopy','wykop','odwodnienie wykopow') then '(robot[a-z]* ziemn[a-z]*|wykop[a-z]*|odwodni[a-z]* wykop[a-z]*|iglofiltr[a-z]*)'
 when q in ('cieplownictwo','ogrzewanie','instalacje grzewcze') then '(ogrzew[a-z]*|cieplown[a-z]*|instalacj[a-z]* grzewcz[a-z]*|wezel[a-z]* ciepln[a-z]*|pompa[a-z]* ciepl[a-z]*|pomp[a-z]* ciepl[a-z]*)'
 when q in ('swiatlowod','swiatlowody','telekomunikacja') then '(swiatlowod[a-z]*|telekomunikacyjn[a-z]*|kanalizacj[a-z]* kablow[a-z]*)'
 when q in ('roboty drogowe','bruk','brukarstwo','kostka brukowa') then '(robot[a-z]* drogow[a-z]*|nawierzchni[a-z]* jezdn[a-z]*|kostk[a-z]* brukow[a-z]*|brukarsk[a-z]*)'
 else null end;
 if pattern is not null and public.tender_intent_normalize(p_title) ~ ('(^| )'||pattern||'( |$)') then return 'Powiązane słownictwo branżowe w tytule'; end if;
 -- Only saved excerpts in the authenticated case/workspace; latest version by
 -- exact title at snapshot, no tender notes, no assumption of actual scope.
 for doc in select d.title,d.content_excerpt from public.tender_documents d
  where d.workspace_id=p_workspace and d.tender_id=p_case and d.created_at<=p_as_of and d.content_excerpt is not null
   and not exists(select 1 from public.tender_documents newer where newer.workspace_id=p_workspace and newer.tender_id=p_case and newer.title=d.title and newer.created_at<=p_as_of and (newer.version,newer.created_at,newer.id)>(d.version,d.created_at,d.id))
  order by d.created_at desc,d.id desc limit 40
 loop
  normalized:=public.tender_intent_normalize(left(doc.content_excerpt,20000));
  if strpos(' '||normalized||' ',' '||q||' ')>0 then return 'Fraza w zapisanym wyciągu: '||left(doc.title,120); end if;
  if pattern is not null and normalized ~ ('(^| )'||pattern||'( |$)') then return 'Powiązane słownictwo w zapisanym wyciągu: '||left(doc.title,120); end if;
 end loop;
 return null;
end;
$$;
revoke all on function public.tender_intent_reason(uuid,uuid,timestamptz,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tender_intent_reason(uuid,uuid,timestamptz,text,text,text,text,text) to service_role;

create or replace function public.read_tender_index(p_workspace uuid,p_phase text,p_deadline text,p_location text,p_query text,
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
   public.tender_intent_reason(p_workspace,c.id,p_as_of,p_query,c.title,c.reference,c.buyer,c.work_location) search_reason
  from public.tender_cases c where c.workspace_id=p_workspace and c.created_at<=p_as_of
 ), filters as materialized (
  select *, (search_reason is not null) text_match, (p_deadline='all' or deadline_bucket=p_deadline) deadline_match,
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
revoke all on function public.read_tender_index(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean) from public,anon,authenticated;
grant execute on function public.read_tender_index(uuid,text,text,text,text,double precision,double precision,numeric,timestamptz,integer,timestamptz,uuid,boolean) to service_role;

-- Optional bounded deadline list; exact dates from case fields only. Requires
-- V9 worksites and V10 location helper, no duplicate event-derived dates.
create or replace function public.read_tender_agenda(p_workspace uuid,p_phase text,p_location text,p_query text,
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
   and public.tender_intent_reason(p_workspace,c.id,p_as_of,p_query,c.title,c.reference,c.buyer,c.work_location) is not null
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
