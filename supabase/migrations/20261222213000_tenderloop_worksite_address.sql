-- Public source evidence for a complete worksite address. Existing tender_cases
-- tenant/service-role-only RLS is unchanged. No buyer/contact/person data.
alter table public.tender_cases
  add column location_review_address jsonb
  check (location_review_address is null or (
    jsonb_typeof(location_review_address) = 'object'
    and octet_length(location_review_address::text) <= 1200
    and location_review_address ?& array['city','street','number','simcs','source']
    and location_review_address - array['city','street','number','simcs','source'] = '{}'::jsonb
    and jsonb_typeof(location_review_address->'city') = 'string'
    and length(location_review_address->>'city') between 2 and 80
    and jsonb_typeof(location_review_address->'street') = 'string'
    and length(location_review_address->>'street') between 2 and 101
    and jsonb_typeof(location_review_address->'number') = 'string'
    and (location_review_address->>'number') ~ '^[0-9]{1,4}[A-Za-z]?$'
    and jsonb_typeof(location_review_address->'simcs') = 'array'
    and jsonb_array_length(location_review_address->'simcs') between 1 and 30
    and not jsonb_path_exists(location_review_address, '$.simcs[*] ? (@.type() != "string" || !(@ like_regex "^[0-9]{7}$"))')
    and jsonb_typeof(location_review_address->'source') = 'string'
    and (location_review_address->>'source') in ('tytuł ogłoszenia','opis przedmiotu zamówienia','miejsce wskazane w ogłoszeniu')
  ));
-- Small bounded retry queue for approximate worksite points only; manual
-- verification and terminal address rejection clear the scheduled next retry.
create index tender_cases_address_review_queue
  on public.tender_cases(workspace_id,location_review_next_at,location_review_checked_at)
  where status='new' and source in ('bzp','ted') and location_review_status='located'
    and location_review_address is not null and location_accuracy_km > 0.1
    and location_review_next_at is not null;
