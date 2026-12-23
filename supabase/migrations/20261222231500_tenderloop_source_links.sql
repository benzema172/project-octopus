-- Atomic legacy BZP source URL repair from fresh official feed. No stage,
-- deadline, coordinates, manual values or user-entered custom links touched.
create function public.verify_tender_source_links(p_workspace_id uuid,p_candidates jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare changed_count integer;
begin
 if jsonb_typeof(p_candidates)<>'array' or jsonb_array_length(p_candidates)>200 then raise exception 'Invalid official source link batch'; end if;
 with input as (
  select x.external_id,x.title,x.source_url
  from jsonb_to_recordset(p_candidates) x(external_id text,title text,source_url text)
  where x.external_id ~ '^[0-9]{4}/BZP [0-9]{8}/01$'
    and length(x.title) between 1 and 350 and nullif(btrim(x.title),'') is not null
    and x.source_url ~ '^https://ezamowienia\.gov\.pl/mo-client-board/bzp/notice-details/id/[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
 ), by_id as (
  select external_id,min(title) title,min(source_url) source_url
  from input group by external_id having count(distinct title)=1 and count(distinct source_url)=1
 ), unambiguous as (
  select x.*,'https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/'||replace(replace(x.external_id,'/','%2F'),' ','%20') old_url
  from by_id x where not exists(select 1 from input y where lower(y.source_url)=lower(x.source_url) and y.external_id<>x.external_id)
 ), changed as (
  update public.tender_cases c set source_url=x.source_url
  from unambiguous x
  where c.workspace_id=p_workspace_id and c.source='bzp' and c.external_id=x.external_id and c.title=x.title and c.source_url=x.old_url
  returning c.id,c.external_id,c.title,x.old_url,c.source_url
 ), audited as (
  insert into public.tender_events(workspace_id,tender_id,kind,detail)
  select p_workspace_id,id,'source_link_verified',jsonb_build_object(
   'external_id',external_id,'title',title,'old_source_url',old_url,'source_url',source_url,'evidence','fresh_official_bzp_object_id'
  ) from changed returning id
 ) select count(*) into changed_count from audited;
 return changed_count;
end $$;
revoke all on function public.verify_tender_source_links(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.verify_tender_source_links(uuid,jsonb) to service_role;
