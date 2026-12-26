-- Internal discussion, separate from the general case event stream.
-- Authors are immutable principal IDs; no names, emails or external notification.
create table public.tender_discussions(
 id uuid primary key,
 workspace_id uuid not null,
 tender_id uuid not null,
 author_id uuid not null,
 scope_key text not null check(scope_key='team' or scope_key=author_id::text),
 parent_id uuid,
 kind text not null check(kind in ('comment','decision')),
 body text not null check(length(btrim(body)) between 1 and 2000),
 mentions uuid[] not null default '{}',
 acknowledged_by uuid[] not null default '{}',
 created_at timestamptz not null default now(),
 check(cardinality(mentions)<=10 and array_position(mentions,null) is null),
 check(cardinality(acknowledged_by)<=10 and acknowledged_by <@ mentions and array_position(acknowledged_by,null) is null),
 check(scope_key='team' or cardinality(mentions)=0),
 check(parent_id is null or parent_id<>id),
 unique(workspace_id,tender_id,scope_key,id),
 foreign key(workspace_id,tender_id) references public.tender_cases(workspace_id,id) on delete cascade,
 foreign key(workspace_id,tender_id,scope_key,parent_id) references public.tender_discussions(workspace_id,tender_id,scope_key,id) on delete cascade
);
create index tender_discussions_case_order_idx on public.tender_discussions(workspace_id,tender_id,scope_key,created_at desc,id desc);
create index tender_discussions_parent_idx on public.tender_discussions(workspace_id,tender_id,scope_key,parent_id);
create index tender_discussions_mentions_idx on public.tender_discussions using gin(mentions) where scope_key='team';
create index tender_discussions_inbox_order_idx on public.tender_discussions(workspace_id,created_at desc,id desc) where scope_key='team';
alter table public.tender_discussions enable row level security;
revoke all on public.tender_discussions from public,anon,authenticated,service_role;
grant select,insert on public.tender_discussions to service_role;
grant update(acknowledged_by) on public.tender_discussions to service_role;
create function public.ack_tender_discussion(p_workspace uuid,p_id uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
begin
 update public.tender_discussions set acknowledged_by=case when p_actor=any(acknowledged_by) then acknowledged_by else array_append(acknowledged_by,p_actor) end
 where workspace_id=p_workspace and id=p_id and scope_key='team' and p_actor=any(mentions);
 return found;
end;
$$;
revoke all on function public.ack_tender_discussion(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ack_tender_discussion(uuid,uuid,uuid) to service_role;
