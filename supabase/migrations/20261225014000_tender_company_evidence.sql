-- Company procurement evidence metadata only. Access through admin-authorized API.
create table public.tender_company_evidence(
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 revision integer not null check(revision>0),
 records jsonb not null check(jsonb_typeof(records)='array' and jsonb_array_length(records)<=60 and octet_length(records::text)<=100000),
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now()
);
create index tender_company_evidence_updated_by_idx on public.tender_company_evidence(updated_by);
alter table public.tender_company_evidence enable row level security;
revoke all on public.tender_company_evidence from public,anon,authenticated,service_role;
grant select,insert,update on public.tender_company_evidence to service_role;
create function public.save_tender_company_evidence(p_workspace uuid,p_actor uuid,p_expected_revision integer,p_records jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare result jsonb;
begin
 if p_actor is null or p_expected_revision is null or p_expected_revision<0 or p_expected_revision>=2147483647 or p_records is null or jsonb_typeof(p_records)<>'array' or jsonb_array_length(p_records)>60 or octet_length(p_records::text)>100000 then
  raise exception 'invalid company evidence';
 end if;
 if p_expected_revision=0 then
  insert into public.tender_company_evidence(workspace_id,revision,records,updated_by)
  values(p_workspace,1,p_records,p_actor) on conflict(workspace_id) do nothing
  returning jsonb_build_object('revision',revision,'records',records) into result;
 else
  update public.tender_company_evidence set revision=revision+1,records=p_records,updated_by=p_actor,updated_at=now()
  where workspace_id=p_workspace and revision=p_expected_revision
    and not exists(select 1 from jsonb_array_elements(records) old_record where not exists(select 1 from jsonb_array_elements(p_records) new_record where new_record->>'id'=old_record->>'id'))
  returning jsonb_build_object('revision',revision,'records',records) into result;
 end if;
 return result;
end;
$$;
revoke all on function public.save_tender_company_evidence(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_tender_company_evidence(uuid,uuid,integer,jsonb) to service_role;
