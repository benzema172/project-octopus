-- Optional secondary, manually confirmed net approximate plan value.
-- Not the statutory estimate of the actual procedure, funding budget or offer.
alter table public.tender_cases
 add column planned_value_pln numeric,
 add column planned_value_plan_ref text,
 add column planned_value_position text,
 add column planned_value_source_url text,
 add column planned_value_evidence text,
 add column planned_value_recorded_at timestamptz,
 add constraint tender_cases_planned_value_check check(
  (planned_value_pln is null and planned_value_plan_ref is null and planned_value_position is null and planned_value_source_url is null and planned_value_evidence is null and planned_value_recorded_at is null)
  or (
   source='bzp' and external_id ~ '^[0-9]{4}/BZP [0-9]{8}/01$'
   and planned_value_pln is not null and planned_value_pln>0 and planned_value_pln<=100000000000 and planned_value_pln=round(planned_value_pln,2)
   and planned_value_plan_ref is not null and planned_value_plan_ref ~ '^[0-9]{4}/BZP [0-9]{8}/(0[1-9]|[1-9][0-9])/P$'
   and planned_value_position is not null and planned_value_position ~ '^[12]\.[123]\.[1-9][0-9]{0,3}$'
   and planned_value_source_url is not null and split_part(planned_value_source_url,'#',1)='https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber='||replace(replace(planned_value_plan_ref,'/','%2F'),' ','+')
   and (position('#' in planned_value_source_url)=0 or planned_value_source_url ~ '#page=[1-9][0-9]{0,3}$' and length(planned_value_source_url)-length(replace(planned_value_source_url,'#',''))=1)
   and planned_value_evidence is not null and length(btrim(planned_value_evidence)) between 1 and 1000 and planned_value_recorded_at is not null
  )
 );
-- Existing tenant RLS is unchanged. CAS and audit are atomic for explicit
-- plan confirmation or clear; no automatic public PDF fetch or import.
create function public.set_tender_planned_value(p_workspace uuid,p_tender uuid,p_actor uuid,p_expected_updated_at timestamptz,p_plan jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare old_row public.tender_cases%rowtype; new_row public.tender_cases%rowtype;
begin
 select * into old_row from public.tender_cases where workspace_id=p_workspace and id=p_tender and updated_at=p_expected_updated_at for update;
 if not found then return null; end if;
 if p_plan is not null and p_plan<>'null'::jsonb then
  if old_row.source<>'bzp' or old_row.external_id !~ '^[0-9]{4}/BZP [0-9]{8}/01$' or old_row.worksite_set is not null or old_row.location_review_status in ('multi_site','area')
   or jsonb_typeof(p_plan)<>'object' or p_plan->>'case_title' is distinct from old_row.title
   or p_plan->'confirmed' is distinct from 'true'::jsonb or p_plan->'whole_scope' is distinct from 'true'::jsonb or p_plan->'single_position' is distinct from 'true'::jsonb
   or p_plan->>'plan_ref' is distinct from p_plan->>'notice_plan_ref' or p_plan->>'position' is distinct from p_plan->>'notice_plan_position'
   or p_plan->>'plan_title' is distinct from p_plan->>'notice_plan_title'
   or p_plan->>'plan_title' is distinct from btrim(btrim(regexp_replace(old_row.title,'[[:space:]]+',' ','g')),'„”"“') then raise exception 'Unverified planned value scope'; end if;
  update public.tender_cases set
   planned_value_pln=(p_plan->>'amount_pln')::numeric,planned_value_plan_ref=p_plan->>'plan_ref',planned_value_position=p_plan->>'position',
   planned_value_source_url=p_plan->>'source_url',planned_value_evidence=p_plan->>'evidence',planned_value_recorded_at=now()
   where workspace_id=p_workspace and id=p_tender and updated_at=p_expected_updated_at returning * into new_row;
 else
  update public.tender_cases set planned_value_pln=null,planned_value_plan_ref=null,planned_value_position=null,planned_value_source_url=null,planned_value_evidence=null,planned_value_recorded_at=null
   where workspace_id=p_workspace and id=p_tender and updated_at=p_expected_updated_at returning * into new_row;
 end if;
 if not found then return null; end if;
 insert into public.tender_events(workspace_id,tender_id,actor_id,kind,detail) values(p_workspace,p_tender,p_actor,'tender_planned_value_changed',jsonb_build_object(
  'previous',jsonb_build_object('amount_pln',old_row.planned_value_pln,'plan_ref',old_row.planned_value_plan_ref,'position',old_row.planned_value_position,'source_url',old_row.planned_value_source_url,'evidence',old_row.planned_value_evidence,'recorded_at',old_row.planned_value_recorded_at),
  'current',p_plan));
 return to_jsonb(new_row);
end $$;
revoke all on function public.set_tender_planned_value(uuid,uuid,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.set_tender_planned_value(uuid,uuid,uuid,timestamptz,jsonb) to service_role;
