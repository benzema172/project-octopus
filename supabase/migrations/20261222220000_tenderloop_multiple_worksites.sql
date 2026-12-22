-- Store a small verifiable set of actual worksites on the same tenant-private
-- tender row; there is one status/value, and no fabricated parent centroid.
create function public.valid_tender_worksite_set(v jsonb)
returns boolean language plpgsql immutable strict set search_path = pg_catalog as $$
declare p jsonb; u jsonb; n integer; m integer; expected integer;
begin
  if jsonb_typeof(v) <> 'object' or octet_length(v::text)>18000
    or not (v ?& array['completeness','expected_count','points','unresolved'])
    or v - array['completeness','expected_count','points','unresolved'] <> '{}'::jsonb
    or jsonb_typeof(v->'completeness') <> 'string'
    or v->>'completeness' not in ('complete','partial')
    or jsonb_typeof(v->'points') <> 'array' or jsonb_typeof(v->'unresolved') <> 'array'
  then return false; end if;
  n:=jsonb_array_length(v->'points');m:=jsonb_array_length(v->'unresolved');
  if n+m<1 or n+m>16 then return false; end if;
  if jsonb_typeof(v->'expected_count')='null' then expected:=null;
  elsif jsonb_typeof(v->'expected_count')='number' and (v->>'expected_count') ~ '^[0-9]{1,2}$' then
    expected:=(v->>'expected_count')::integer;
    if expected<2 or expected>16 or expected<>n+m then return false; end if;
  else return false; end if;
  if v->>'completeness'='complete' and (expected is null or expected<>n or n<2 or m<>0) then return false; end if;
  if v->>'completeness'='partial' and expected is not null and m=0 then return false; end if;
  for p in select value from jsonb_array_elements(v->'points') loop
     if jsonb_typeof(p)<>'object'
       or not(p ?& array['label','latitude','longitude','accuracy_km','simc','registry','source'])
       or p-array['label','latitude','longitude','accuracy_km','simc','registry','source']<>'{}'::jsonb
       or jsonb_typeof(p->'label')<>'string' or length(p->>'label') not between 1 and 250
       or jsonb_typeof(p->'latitude')<>'number' or (p->>'latitude')::numeric not between 49 and 55
       or jsonb_typeof(p->'longitude')<>'number' or (p->>'longitude')::numeric not between 14 and 25
       or jsonb_typeof(p->'accuracy_km')<>'number' or (p->>'accuracy_km')::numeric not between 0.1 and 50
       or jsonb_typeof(p->'simc')<>'string' or (p->>'simc') !~ '^[0-9]{7}$'
       or jsonb_typeof(p->'registry')<>'string' or length(p->>'registry') not between 1 and 200
       or (p->>'registry') !~ '^GUGiK (PRNG|UUG / PRG)'
       or jsonb_typeof(p->'source')<>'string' or length(p->>'source') not between 1 and 350
     then return false; end if;
  end loop;
  if (select count(distinct value->>'simc') from jsonb_array_elements(v->'points'))<>n then return false; end if;
  for u in select value from jsonb_array_elements(v->'unresolved') loop
    if jsonb_typeof(u)<>'string' or length(u#>>'{}') not between 1 and 250 then return false; end if;
  end loop;
  if (select count(distinct value) from jsonb_array_elements(v->'unresolved'))<>m then return false; end if;
  return true;
exception when others then return false;
end $$;
revoke all on function public.valid_tender_worksite_set(jsonb) from public,anon,authenticated;
grant execute on function public.valid_tender_worksite_set(jsonb) to service_role;
alter table public.tender_cases
  add column worksite_set jsonb
  check(worksite_set is null or (
    public.valid_tender_worksite_set(worksite_set)
    and latitude is null and longitude is null
    and location_review_status in ('multi_site','area')
  ));
