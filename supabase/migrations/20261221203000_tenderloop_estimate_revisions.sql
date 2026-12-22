create table public.tender_estimate_revisions(
  workspace_id uuid not null,
  tender_id uuid not null,
  revision integer not null check (revision > 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
  author_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, tender_id, revision),
  foreign key (workspace_id, tender_id) references public.tender_cases(workspace_id,id) on delete cascade
);
alter table public.tender_estimate_revisions enable row level security;
revoke all on public.tender_estimate_revisions from public, anon, authenticated, service_role;
grant select,insert on public.tender_estimate_revisions to service_role;
create unique index tender_events_clarification_resolution_once
  on public.tender_events(workspace_id,tender_id,(detail->>'event_id')) where kind='clarification_resolved';
create index tender_events_clarification_queue
  on public.tender_events(workspace_id,tender_id,id) where kind='clarification_logged';
