-- Private append-only observations, distinct from advertised cases and procurement budgets.
create table public.tender_plan_watch (
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 revision integer not null check (revision>=1),
 observations jsonb not null check (jsonb_typeof(observations)='array' and jsonb_array_length(observations) between 1 and 1000),
 updated_at timestamptz not null default now(), updated_by uuid not null
);
alter table public.tender_plan_watch enable row level security;
revoke all on public.tender_plan_watch from public,anon,authenticated,service_role;
grant select,insert,update on public.tender_plan_watch to service_role;
-- Rows validated by the authenticated server route's canonical BZP importer.
-- Merge by exact version+position, never overwrite a reviewed observation.
create function public.save_tender_plan_watch(p_workspace uuid,p_actor uuid,p_revision integer,p_incoming jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare old_row public.tender_plan_watch%rowtype; new_row public.tender_plan_watch%rowtype;
 history jsonb; item jsonb; existing jsonb; keys text[]:='{}'; k text;
begin
 if p_workspace is null or p_actor is null or p_revision is null or p_revision<0 or jsonb_typeof(p_incoming) is distinct from 'array' or jsonb_array_length(p_incoming) not between 1 and 100 then raise exception 'Invalid plan batch';end if;
 -- Create-on-first-save race: lock workspace row before observing/inserting.
 perform 1 from public.workspaces where id=p_workspace for update;
 if not found then return null;end if;
 select * into old_row from public.tender_plan_watch where workspace_id=p_workspace for update;
 if coalesce(old_row.revision,0)<>p_revision then return null;end if;
 history:=coalesce(old_row.observations,'[]'::jsonb);
 for item in select * from jsonb_array_elements(p_incoming) loop
  if jsonb_typeof(item)<>'object' or item->>'ref' !~ '^[0-9]{4}/BZP [0-9]{8}/[0-9]{2}/P$' or item->>'position' !~ '^[12]\.[123]\.[1-9][0-9]{0,3}$' or item->>'ref' is null or item->>'position' is null then raise exception 'Invalid position key';end if;
  k:=(item->>'ref')||':'||(item->>'position');
  if k=any(keys) then raise exception 'Duplicate position';end if; keys:=array_append(keys,k);
  if exists(select 1 from jsonb_array_elements(history) obs where obs->>'ref'=item->>'ref' and (obs->>'planYear',obs->>'publicationDate',obs->>'family',obs->>'version') is distinct from (item->>'planYear',item->>'publicationDate',item->>'family',item->>'version')) then raise exception 'Conflicting plan version header';end if;
  select obs into existing from jsonb_array_elements(history) obs where obs->>'ref'=item->>'ref' and obs->>'position'=item->>'position';
  if existing is not null then
   if existing is distinct from item then raise exception 'Conflicting verified position';end if;
  else history:=history||jsonb_build_array(item);end if;
 end loop;
 if jsonb_array_length(history)>1000 then raise exception 'Plan history limit reached';end if;
 if history=old_row.observations then return to_jsonb(old_row);end if;
 insert into public.tender_plan_watch(workspace_id,revision,observations,updated_by)
 values(p_workspace,p_revision+1,history,p_actor)
 on conflict(workspace_id) do update set revision=excluded.revision,observations=excluded.observations,updated_at=now(),updated_by=excluded.updated_by
 where tender_plan_watch.revision=p_revision returning * into new_row;
 return to_jsonb(new_row);
end $$;
revoke all on function public.save_tender_plan_watch(uuid,uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_tender_plan_watch(uuid,uuid,integer,jsonb) to service_role;
