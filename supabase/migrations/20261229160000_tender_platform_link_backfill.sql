-- Original BZP 3.1 and 8.2 matching link, extracted from the normal feed by the
-- service-only scanner. Never replace a custom link, changed original, user
-- edited identity/link or an ambiguous portal. Preserve original BZP source.
create function public.verify_tender_platform_links(p_workspace_id uuid,p_candidates jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare changed_count integer;
begin
 if jsonb_typeof(p_candidates) is distinct from 'array' or jsonb_array_length(p_candidates)>200 then raise exception 'Invalid official platform link batch'; end if;
 with input as (
  select x.external_id,x.title,x.buyer,x.reference,x.published_at,x.source_url,x.procedure_url
  from jsonb_to_recordset(p_candidates) x(external_id text,title text,buyer text,reference text,published_at timestamptz,source_url text,procedure_url text)
  where x.external_id ~ '^[0-9]{4}/BZP [0-9]{8}/01$'
    and length(btrim(x.title)) between 1 and 350 and length(btrim(x.buyer)) between 1 and 250
    and x.reference ~ '^ocds-148610-[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
    and x.published_at is not null
    and x.source_url ~ '^https://ezamowienia[.]gov[.]pl/mo-client-board/bzp/notice-details/id/[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
    and x.procedure_url ~ '^https://platformazakupowa[.]pl/transakcja/[1-9][0-9]{0,14}$'
 ), by_id as (
  select external_id,min(title) title,min(buyer) buyer,min(reference) reference,min(published_at) published_at,min(source_url) source_url,min(procedure_url) procedure_url
  from input group by external_id having count(distinct (title,buyer,reference,published_at,source_url,procedure_url))=1
 ), unambiguous as (
  select x.*,'https://ezamowienia.gov.pl/mp-client/search/list/'||x.reference old_url
  from by_id x where not exists(select 1 from input y where y.external_id<>x.external_id and (lower(y.source_url)=lower(x.source_url) or y.reference=x.reference or y.procedure_url=x.procedure_url))
 ), changed as (
  update public.tender_cases c set procedure_url=x.procedure_url
  from unambiguous x
  where c.workspace_id=p_workspace_id and c.source='bzp' and c.external_id=x.external_id and c.reference=x.reference and c.title=x.title and c.buyer=x.buyer
    and date_trunc('milliseconds',c.published_at)=date_trunc('milliseconds',x.published_at) and c.source_url=x.source_url and c.procedure_url=x.old_url
    and c.source_revision_published_at is null and c.revision_key is null
    and not exists(select 1 from public.tender_events e where e.workspace_id=c.workspace_id and e.tender_id=c.id and e.kind='case_changed'
      and (jsonb_typeof(e.detail->'fields') is distinct from 'array' or (e.detail->'fields') ?| array['procedure_url','source_url','reference','title','buyer']))
    and not exists(select 1 from public.tender_cases other where other.workspace_id=c.workspace_id and other.id<>c.id and (other.procedure_url=x.procedure_url or other.source_url=x.procedure_url or other.reference=x.reference))
  returning c.id,c.external_id,c.title,c.source_url,x.old_url,c.procedure_url
 ), audited as (
  insert into public.tender_events(workspace_id,tender_id,kind,detail)
  select p_workspace_id,id,'source_link_verified',jsonb_build_object('external_id',external_id,'title',title,'source_url',source_url,'old_procedure_url',old_url,'procedure_url',procedure_url,'evidence','fresh_original_bzp_fields_3_1_and_8_2')
  from changed returning id
 ) select count(*) into changed_count from audited;
 return changed_count;
end $$;
revoke all on function public.verify_tender_platform_links(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.verify_tender_platform_links(uuid,jsonb) to service_role;
