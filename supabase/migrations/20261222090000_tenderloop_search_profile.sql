alter table public.tender_settings
  drop constraint tender_settings_radius_km_check,
  add constraint tender_settings_radius_km_check check (radius_km > 0 and radius_km <= 150) not valid,
  add column industries text[] not null default array['construction','sanitary','electrical','small_road','hvac','telecom']::text[]
    check (industries <@ array['construction','sanitary','electrical','small_road','general_road','design','hvac','telecom']::text[]);

alter table public.tender_cases
  add column location_accuracy_km numeric check (location_accuracy_km is null or location_accuracy_km between 0 and 1000);
