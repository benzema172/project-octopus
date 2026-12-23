-- Dedicated TenderLoop free OpenRouter credentials. No cross-company fallback.
-- A disconnected row is retained so a previous scoped environment key cannot reappear.
create table if not exists public.tender_free_openrouter_connections (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  vault_secret_id uuid,
  updated_at timestamptz not null default now()
);
alter table public.tender_free_openrouter_connections enable row level security;
revoke all on public.tender_free_openrouter_connections from public, anon, authenticated;
grant select,insert,update,delete on public.tender_free_openrouter_connections to service_role;

create or replace function public.tender_free_openrouter_status(p_workspace_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce((select jsonb_build_object('recorded',true,'configured',c.vault_secret_id is not null,'updated_at',c.updated_at)
 from public.tender_free_openrouter_connections c where c.workspace_id=p_workspace_id),jsonb_build_object('recorded',false,'configured',false,'updated_at',null));
$$;

create or replace function public.tender_free_openrouter_secret(p_workspace_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
 return coalesce((select jsonb_build_object('recorded',true,'configured',c.vault_secret_id is not null,'secret',
 (select s.decrypted_secret from vault.decrypted_secrets s where s.id=c.vault_secret_id and s.name='octopus_tender_free_openrouter_'||p_workspace_id::text))
 from public.tender_free_openrouter_connections c where c.workspace_id=p_workspace_id),jsonb_build_object('recorded',false,'configured',false,'secret',null));
end;
$$;

create or replace function public.tender_free_openrouter_set(p_workspace_id uuid,p_secret text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text:='octopus_tender_free_openrouter_'||p_workspace_id::text;
begin
 if p_workspace_id is null or p_secret is null or p_secret !~ '^sk-or-v1-[a-f0-9]{64}$' then raise exception 'Invalid TenderLoop credential'; end if;
 insert into public.tender_free_openrouter_connections(workspace_id) values(p_workspace_id) on conflict(workspace_id) do nothing;
 select c.vault_secret_id into v_id from public.tender_free_openrouter_connections c where c.workspace_id=p_workspace_id for update;
 if v_id is null then
  v_id:=vault.create_secret(p_secret,v_name,'TenderLoop workspace OpenRouter free credential');
 else
  if not exists(select 1 from vault.secrets where id=v_id and name=v_name) then raise exception 'Invalid TenderLoop vault reference'; end if;
  perform vault.update_secret(v_id,p_secret,v_name,'TenderLoop workspace OpenRouter free credential');
 end if;
 update public.tender_free_openrouter_connections set vault_secret_id=v_id,updated_at=now() where workspace_id=p_workspace_id;
 return true;
end;
$$;

create or replace function public.tender_free_openrouter_disconnect(p_workspace_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
 if p_workspace_id is null then raise exception 'Missing workspace'; end if;
 insert into public.tender_free_openrouter_connections(workspace_id) values(p_workspace_id) on conflict(workspace_id) do nothing;
 select vault_secret_id into v_id from public.tender_free_openrouter_connections where workspace_id=p_workspace_id for update;
 update public.tender_free_openrouter_connections set vault_secret_id=null,updated_at=now() where workspace_id=p_workspace_id;
 delete from vault.secrets where id=v_id and name='octopus_tender_free_openrouter_'||p_workspace_id::text;
 return true;
end;
$$;

-- Also delete orphaned secrets when an administrator deletes their workspace.
create or replace function public.tender_free_openrouter_cleanup()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 delete from vault.secrets where id=old.vault_secret_id and name='octopus_tender_free_openrouter_'||old.workspace_id::text;
 return old;
end;
$$;
drop trigger if exists tender_free_openrouter_cleanup on public.tender_free_openrouter_connections;
create trigger tender_free_openrouter_cleanup after delete on public.tender_free_openrouter_connections for each row execute function public.tender_free_openrouter_cleanup();

revoke all on function public.tender_free_openrouter_status(uuid),public.tender_free_openrouter_secret(uuid),public.tender_free_openrouter_set(uuid,text),public.tender_free_openrouter_disconnect(uuid),public.tender_free_openrouter_cleanup() from public,anon,authenticated;
grant execute on function public.tender_free_openrouter_status(uuid),public.tender_free_openrouter_secret(uuid),public.tender_free_openrouter_set(uuid,text),public.tender_free_openrouter_disconnect(uuid),public.tender_free_openrouter_cleanup() to service_role;
