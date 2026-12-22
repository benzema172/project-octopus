-- Values are optional, evidence-backed map context (not bid prices). The existing
-- private-table RLS/grants are unchanged; no automatic guesses or backfill.
alter table public.tender_settings
  add column value_low_max_pln numeric not null default 500000,
  add column value_mid_max_pln numeric not null default 2000000,
  add constraint tender_settings_value_thresholds_check check (
    value_low_max_pln > 0 and value_mid_max_pln > value_low_max_pln
    and value_mid_max_pln <= 100000000000 and value_low_max_pln = round(value_low_max_pln,2)
    and value_mid_max_pln = round(value_mid_max_pln,2)
  );

alter table public.tender_cases
  add column value_pln numeric,
  add column value_basis text,
  add column value_kind text,
  add column value_source_url text,
  add column value_evidence text,
  add column value_recorded_at timestamptz,
  add constraint tender_cases_verified_value_check check (
    (value_pln is null and value_basis is null and value_kind is null
      and value_source_url is null and value_evidence is null and value_recorded_at is null)
    or (
      value_pln is not null and value_pln > 0 and value_pln <= 100000000000
      and value_pln = round(value_pln,2)
      and value_basis is not null and value_basis in ('net','gross')
      and value_kind is not null and value_kind in ('official_estimate','buyer_budget','manual_verified')
      and (value_kind <> 'buyer_budget' or value_basis = 'gross')
      and value_source_url is not null and value_source_url ~ '^https://[^[:space:]@/]+(/|$)' and char_length(value_source_url) <= 2048
      and value_evidence is not null and length(btrim(value_evidence)) between 1 and 1000
      and value_recorded_at is not null
    )
  );
