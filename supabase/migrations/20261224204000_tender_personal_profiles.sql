-- Per-user, per-workspace profiles. Read/write only through authorized service API.
-- No interaction with the shared tender_settings/scanner configuration.
create table public.tender_personal_profiles(
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 revision integer not null check(revision>0),
 profiles jsonb not null check(jsonb_typeof(profiles)='array' and jsonb_array_length(profiles)<=8 and octet_length(profiles::text)<=20000),
 updated_at timestamptz not null default now(),
 primary key(workspace_id,user_id)
);
alter table public.tender_personal_profiles enable row level security;
revoke all on public.tender_personal_profiles from public,anon,authenticated,service_role;
grant select,insert,update on public.tender_personal_profiles to service_role;
create function public.save_tender_personal_profiles(p_workspace uuid,p_user uuid,p_expected_revision integer,p_profiles jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare result jsonb;
begin
 if p_expected_revision is null or p_expected_revision<0 or p_expected_revision>=2147483647 or p_profiles is null or jsonb_typeof(p_profiles)<>'array' or jsonb_array_length(p_profiles)>8 or octet_length(p_profiles::text)>20000 then
  raise exception 'invalid personal profiles';
 end if;
 if p_expected_revision=0 then
  insert into public.tender_personal_profiles(workspace_id,user_id,revision,profiles)
   values(p_workspace,p_user,1,p_profiles) on conflict(workspace_id,user_id) do nothing
   returning jsonb_build_object('revision',revision,'profiles',profiles) into result;
 else
  update public.tender_personal_profiles set revision=revision+1,profiles=p_profiles,updated_at=now()
   where workspace_id=p_workspace and user_id=p_user and revision=p_expected_revision
   returning jsonb_build_object('revision',revision,'profiles',profiles) into result;
 end if;
 return result;
end;
$$;
revoke all on function public.save_tender_personal_profiles(uuid,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_tender_personal_profiles(uuid,uuid,integer,jsonb) to service_role;
