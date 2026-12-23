-- Complete, explicitly checked multi-position plan sums. Legacy single position stays intact.
create function public.valid_tender_planned_items(p_items jsonb,p_ref text,p_amount numeric,p_position text,p_source text)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare i jsonb; ids text[]:='{}'; total numeric:=0; n numeric; source text;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' then return false; end if;
 if jsonb_array_length(p_items) not between 2 and 12 then return false; end if;
 if p_ref is null or p_amount is null or p_position is null or p_source is null then return false; end if;
 if p_items->0->>'position' is distinct from p_position or p_items->0->>'source_url' is distinct from p_source then return false; end if;
 for i in select * from jsonb_array_elements(p_items) loop
  if jsonb_typeof(i)<>'object' or jsonb_typeof(i->'amount_pln') is distinct from 'number'
    or not coalesce(i->>'position' ~ '^[12]\.[123]\.[1-9][0-9]{0,3}$',false) or i->>'position'=any(ids)
    or length(btrim(coalesce(i->>'plan_title',''))) not between 1 and 350 or i->>'plan_title' is distinct from i->>'notice_title'
    or length(btrim(coalesce(i->>'evidence',''))) not between 1 and 300 then return false; end if;
  n:=(i->>'amount_pln')::numeric;
  if n<=0 or n>100000000000 or n<>round(n,2) then return false; end if;
  source:=i->>'source_url';
  if source is null or split_part(source,'#',1)<>'https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber='||replace(replace(p_ref,'/','%2F'),' ','+')
    or (position('#' in source)>0 and (source !~ '#page=[1-9][0-9]{0,3}$' or length(source)-length(replace(source,'#',''))<>1)) then return false; end if;
  ids:=array_append(ids,i->>'position'); total:=total+n;
 end loop;
 return total=p_amount and total<=100000000000;
end $$;
revoke all on function public.valid_tender_planned_items(jsonb,text,numeric,text,text) from public,anon,authenticated,service_role;
grant execute on function public.valid_tender_planned_items(jsonb,text,numeric,text,text) to service_role;
alter table public.tender_cases add column planned_value_items jsonb,
 add constraint tender_cases_planned_items_check check(planned_value_items is null or public.valid_tender_planned_items(planned_value_items,planned_value_plan_ref,planned_value_pln,planned_value_position,planned_value_source_url));
create or replace function public.set_tender_planned_value(p_workspace uuid,p_tender uuid,p_actor uuid,p_expected_updated_at timestamptz,p_plan jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare old_row public.tender_cases%rowtype; new_row public.tender_cases%rowtype;
begin
 select * into old_row from public.tender_cases where workspace_id=p_workspace and id=p_tender and updated_at=p_expected_updated_at for update;
 if not found then return null; end if;
 if p_plan is not null and p_plan<>'null'::jsonb then
  if old_row.source<>'bzp' or old_row.external_id !~ '^[0-9]{4}/BZP [0-9]{8}/01$' or old_row.worksite_set is not null or old_row.location_review_status in ('multi_site','area')
   or jsonb_typeof(p_plan)<>'object' or p_plan->>'case_title' is distinct from old_row.title
   or p_plan->'confirmed' is distinct from 'true'::jsonb or p_plan->'whole_scope' is distinct from 'true'::jsonb
   or p_plan->>'plan_ref' is distinct from p_plan->>'notice_plan_ref'
   or p_plan->>'notice_plan_title' is distinct from btrim(btrim(regexp_replace(old_row.title,'[[:space:]]+',' ','g')),'„”"“')
   or not coalesce((
    (p_plan->'single_position'='true'::jsonb and p_plan->>'position'=p_plan->>'notice_plan_position' and p_plan->>'plan_title'=p_plan->>'notice_plan_title' and p_plan->'items' is null)
    or (p_plan->'single_position'='false'::jsonb and p_plan->'no_overlap'='true'::jsonb and
        public.valid_tender_planned_items(p_plan->'items',p_plan->>'plan_ref',(p_plan->>'amount_pln')::numeric,p_plan->>'position',p_plan->>'source_url') and
        jsonb_typeof(p_plan->'notice_plan_positions')='array'
        and jsonb_array_length(p_plan->'notice_plan_positions')=jsonb_array_length(p_plan->'items')
        and p_plan->'notice_plan_positions' @> (select jsonb_agg(x->'position') from jsonb_array_elements(p_plan->'items') x))
   ),false) then raise exception 'Unverified planned value scope'; end if;
  update public.tender_cases set
   planned_value_items=p_plan->'items',planned_value_pln=(p_plan->>'amount_pln')::numeric,planned_value_plan_ref=p_plan->>'plan_ref',planned_value_position=p_plan->>'position',
   planned_value_source_url=p_plan->>'source_url',planned_value_evidence=p_plan->>'evidence',planned_value_recorded_at=now()
   where workspace_id=p_workspace and id=p_tender and updated_at=p_expected_updated_at returning * into new_row;
 else
  update public.tender_cases set planned_value_items=null,planned_value_pln=null,planned_value_plan_ref=null,planned_value_position=null,planned_value_source_url=null,planned_value_evidence=null,planned_value_recorded_at=null
   where workspace_id=p_workspace and id=p_tender and updated_at=p_expected_updated_at returning * into new_row;
 end if;
 if not found then return null; end if;
 insert into public.tender_events(workspace_id,tender_id,actor_id,kind,detail) values(p_workspace,p_tender,p_actor,'tender_planned_value_changed',jsonb_build_object(
  'previous',jsonb_build_object('items',old_row.planned_value_items,'amount_pln',old_row.planned_value_pln,'plan_ref',old_row.planned_value_plan_ref,'position',old_row.planned_value_position,'source_url',old_row.planned_value_source_url,'evidence',old_row.planned_value_evidence,'recorded_at',old_row.planned_value_recorded_at),
  'current',p_plan));
 return to_jsonb(new_row);
end $$;
revoke all on function public.set_tender_planned_value(uuid,uuid,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.set_tender_planned_value(uuid,uuid,uuid,timestamptz,jsonb) to service_role;
