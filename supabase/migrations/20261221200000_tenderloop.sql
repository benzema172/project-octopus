-- Private TenderLoop workspace data. All client access goes through the
-- existing authenticated workspace + investments authorization boundary.
create table public.tender_settings(
 workspace_id uuid primary key references public.workspaces(id) on delete cascade,
 enabled boolean not null default false,
 radius_km numeric not null default 40 check(radius_km > 0 and radius_km <= 200),
 center_lat double precision not null default 52.808 check(center_lat between -90 and 90),
 center_lon double precision not null default 17.199 check(center_lon between -180 and 180),
 area_label text not null default 'Wągrowiec',
 keywords text[] not null default '{}', sources text[] not null default '{bzp}',
 updated_at timestamptz not null default now()
);
create table public.tender_cases(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 title text not null, reference text, buyer text, work_location text,
 latitude double precision check(latitude between -90 and 90), longitude double precision check(longitude between -180 and 180),
 distance_km numeric check(distance_km >= 0), source text not null, source_url text, procedure_url text,
 external_id text not null, revision_key text, status text not null default 'new'
 check(status in ('new','formal','observed','detailed','priced','submitted','rejected','archived')),
 offer_deadline timestamptz, questions_deadline timestamptz, site_visit_at timestamptz,
 wadium numeric check(wadium >= 0), notes text, formal_checklist jsonb not null default '{}', published_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(workspace_id,id), unique(workspace_id,source,external_id), check((latitude is null)=(longitude is null))
);
create table public.tender_documents(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, tender_id uuid not null, title text not null,
 source_url text, content_excerpt text, version integer not null default 1 check(version>0), created_at timestamptz not null default now(),
 unique(workspace_id,tender_id,id),
 foreign key(workspace_id,tender_id) references public.tender_cases(workspace_id,id) on delete cascade
);
create table public.tender_questions(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null, tender_id uuid not null, document_id uuid,
 title text not null, body text not null check(length(body) <= 10000), evidence text not null default '',
 status text not null default 'draft' check(status in ('draft','approved','sent')),
 version integer not null default 1 check(version>0), dedupe_key text not null, receipt text, approved_at timestamptz,
 approved_by uuid, sent_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(workspace_id,tender_id,dedupe_key),
 foreign key(workspace_id,tender_id) references public.tender_cases(workspace_id,id) on delete cascade,
 foreign key(workspace_id,tender_id,document_id) references public.tender_documents(workspace_id,tender_id,id) deferrable initially deferred,
 check(status = 'draft' or (approved_at is not null and approved_by is not null)),
 check(status <> 'sent' or (sent_at is not null and nullif(btrim(receipt),'') is not null))
);
create table public.tender_scan_runs(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 run_key text not null, status text not null check(status in ('running','ok','partial','error')),
 summary jsonb not null default '{}', created_at timestamptz not null default now(), finished_at timestamptz,
 unique(workspace_id,run_key)
);
create table public.tender_events(
 id uuid primary key default gen_random_uuid(), workspace_id uuid not null references public.workspaces(id) on delete cascade,
 tender_id uuid, kind text not null, detail jsonb not null default '{}', actor_id uuid, created_at timestamptz not null default now(),
 foreign key(workspace_id,tender_id) references public.tender_cases(workspace_id,id) on delete cascade
);
create index tender_cases_recent on public.tender_cases(workspace_id,published_at desc nulls last);
create index tender_documents_recent on public.tender_documents(workspace_id,tender_id,created_at desc);
create index tender_questions_recent on public.tender_questions(workspace_id,tender_id,created_at desc);
create index tender_questions_document_fk on public.tender_questions(workspace_id,tender_id,document_id);
create index tender_cases_reference_lookup on public.tender_cases(workspace_id,source,reference);
create index tender_runs_recent on public.tender_scan_runs(workspace_id,created_at desc);
create index tender_events_recent on public.tender_events(workspace_id,tender_id,created_at desc);
alter table public.tender_settings enable row level security;
alter table public.tender_cases enable row level security;
alter table public.tender_documents enable row level security;
alter table public.tender_questions enable row level security;
alter table public.tender_scan_runs enable row level security;
alter table public.tender_events enable row level security;
revoke all on public.tender_settings,public.tender_cases,public.tender_documents,public.tender_questions,public.tender_scan_runs,public.tender_events from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.tender_settings,public.tender_cases,public.tender_documents,public.tender_questions,public.tender_scan_runs,public.tender_events to service_role;
create trigger tender_settings_touched before update on public.tender_settings for each row execute function public.set_updated_at();
create trigger tender_cases_touched before update on public.tender_cases for each row execute function public.set_updated_at();
create trigger tender_questions_touched before update on public.tender_questions for each row execute function public.set_updated_at();
create unique index tender_document_version_unique on public.tender_documents(workspace_id,tender_id,title,version);
