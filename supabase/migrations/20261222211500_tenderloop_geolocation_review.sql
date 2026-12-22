-- Persistent location review queue. Coordinates remain the existing source of
-- geographic qualification; reason explains why a single point is absent.
-- Additive columns inherit tender_cases existing private, service-role-only RLS.
alter table public.tender_cases
  add column location_review_status text not null default 'pending'
    check (location_review_status in ('pending','located','ambiguous','multi_site','area','missing','provider_error')),
  add column location_review_reason text check (length(location_review_reason) <= 600),
  add column location_review_source text check (length(location_review_source) <= 350),
  add column location_review_candidates integer check (location_review_candidates >= 0),
  add column location_review_attempts integer not null default 0 check (location_review_attempts >= 0 and location_review_attempts <= 20),
  add column location_review_checked_at timestamptz,
  add column location_review_next_at timestamptz;
create index tender_cases_location_review_queue
  on public.tender_cases(workspace_id,location_review_next_at,location_review_checked_at)
  where status='new' and latitude is null and longitude is null and source in ('bzp','ted')
    and location_review_status in ('pending','provider_error');
