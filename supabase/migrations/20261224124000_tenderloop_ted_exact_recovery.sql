-- Exact TED original identity cannot be duplicated by XML padding vs Search
-- API numbers. Existing rows are preserved; an existing conflict fails the migration.
create unique index tender_cases_ted_canonical_unique on public.tender_cases(workspace_id,ltrim(external_id,'0'))
 where source='ted' and external_id ~ '^[0-9]{1,9}-[0-9]{4}$';

-- Service-role-only initial admission; no operation on an existing case's
-- stage, manual fields or revision. The original, optional directly-linked
-- revision and evidence events are one transaction.
create function public.admit_ted_recovery(p_workspace_id uuid,p_actor_id uuid,p_settings_version timestamptz,p_now timestamptz,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.tender_settings%rowtype; r jsonb; tid uuid; prior_ids uuid[]; initial_due timestamptz; final_due timestamptz;
 pub timestamptz; rev_pub timestamptz; lat double precision; lon double precision; accuracy numeric; dist numeric; val numeric; ident text; ref text; result jsonb;
begin
 if p_actor_id is null or p_now is null or p_settings_version is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>12000 then raise exception 'Invalid recovery';end if;
 ident=p_data->>'external_id';ref=p_data->>'reference';
 if ident is null or ident !~ '^[1-9][0-9]{0,8}-[0-9]{4}$' or ref is null or ref !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or (p_data->>'source_url') is distinct from ('https://ted.europa.eu/pl/notice/-/detail/'||ident)
 or coalesce(p_data->>'original_sha256','') !~ '^[a-f0-9]{64}$' or coalesce(p_data->>'original_gazette','') !~ '^[0-9]{3}/[0-9]{4}$'
 or coalesce(length(p_data->>'title'),0) not between 1 and 350 or coalesce(length(p_data->>'buyer'),0) not between 1 and 250
 or coalesce(length(p_data->>'work_location'),0) not between 1 and 250 or coalesce(p_data->>'location_registry','') !~ '^GUGiK (PRNG|UUG / PRG) ' then raise exception 'Invalid original evidence';end if;
 initial_due=(p_data->>'offer_deadline')::timestamptz; pub=(p_data->>'published_at')::timestamptz;
 lat=(p_data->>'latitude')::double precision;lon=(p_data->>'longitude')::double precision;accuracy=(p_data->>'location_accuracy_km')::numeric;dist=(p_data->>'distance_km')::numeric;
 val=(p_data->>'value_pln')::numeric;
 if initial_due is null or pub is null or pub>p_now or initial_due<=pub or lat is null or lat not between 49 and 55 or lon is null or lon not between 14 and 25
 or accuracy is null or accuracy not between 0.1 and 50 or dist is null or dist<0 or (val is not null and (val<=0 or val>100000000000 or val<>round(val,2))) then raise exception 'Invalid bounded evidence';end if;
 r=p_data->'revision';final_due=initial_due;
 if r is not null and r<>'null'::jsonb then
  rev_pub=(r->>'published_at')::timestamptz;final_due=(r->>'deadline')::timestamptz;
  if jsonb_typeof(r)<>'object' or coalesce(r->>'id','') !~ '^[1-9][0-9]{0,8}-[0-9]{4}$' or (r->>'prior') is distinct from ident or r->>'id'=ident
   or (r->>'source_url') is distinct from ('https://ted.europa.eu/pl/notice/-/detail/'||(r->>'id'))
   or coalesce(r->>'sha256','') !~ '^[a-f0-9]{64}$' or coalesce(r->>'gazette','') !~ '^[0-9]{3}/[0-9]{4}$'
   or coalesce(length(r->>'title'),0) not between 1 and 350 or rev_pub is null or rev_pub<=pub or rev_pub>p_now or final_due is null or final_due<=rev_pub then raise exception 'Invalid linked revision';end if;
 end if;
 if final_due<=p_now then return jsonb_build_object('state','expired');end if;
 -- Serialize recovery with deferred queue claim/store. Canonical unique index
 -- protects even against concurrent scanner activity with a differently padded ID.
 perform pg_advisory_xact_lock(hashtextextended('tender-deferred:'||p_workspace_id::text,0));
 select * into s from public.tender_settings where workspace_id=p_workspace_id for update;
 if not found or s.updated_at is distinct from p_settings_version or not s.enabled or not ('ted'=any(s.sources)) or s.radius_km not between 1 and 60
 or abs(s.center_lat-52.808)>0.003 or abs(s.center_lon-17.199)>0.004 or dist+accuracy>=s.radius_km
 or abs(dist-6371*2*asin(sqrt(least(1,power(sin(radians(lat-s.center_lat)/2),2)+cos(radians(s.center_lat))*cos(radians(lat))*power(sin(radians(lon-s.center_lon)/2),2)))))>0.02 then return jsonb_build_object('state','profile_changed');end if;
 select array_agg(id) into prior_ids from public.tender_cases where workspace_id=p_workspace_id and ((source='ted' and ltrim(external_id,'0')=ident) or reference=ref);
 if cardinality(prior_ids)=1 then return jsonb_build_object('state','existing','id',prior_ids[1]);end if;
 if cardinality(prior_ids)>1 then return jsonb_build_object('state','conflict');end if;
 if exists(select 1 from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id and d.source='ted' and (ltrim(d.external_id,'0')=ident or d.notice->>'reference'=ref)) then return jsonb_build_object('state','deferred');end if;
 insert into public.tender_cases(workspace_id,title,reference,buyer,work_location,latitude,longitude,distance_km,location_accuracy_km,source,source_url,external_id,status,published_at,offer_deadline,
  location_review_status,location_review_reason,location_review_source,location_review_attempts,location_review_checked_at,
  value_pln,value_basis,value_kind,value_source_url,value_evidence,value_recorded_at)
 values(p_workspace_id,p_data->>'title',ref,p_data->>'buyer',p_data->>'work_location',lat,lon,dist,accuracy,'ted',p_data->>'source_url',ident,'new',pub,initial_due,
  'located',left(coalesce(p_data->>'location_review_reason','Oficjalne miejsce robót'),600),left(coalesce(p_data->>'location_review_source',p_data->>'location_registry'),350),1,p_now,
  val,case when val is not null then 'net' end,case when val is not null then 'official_estimate' end,case when val is not null then p_data->>'source_url' end,
  case when val is not null then 'TED · BT-27-Procedure: szacunkowa wartość całego postępowania (PLN, bez VAT), nie budżet ani cena oferty.' end,case when val is not null then p_now end)
 on conflict do nothing returning id into tid;
 if tid is null then return jsonb_build_object('state','conflict');end if;
 insert into public.tender_events(workspace_id,tender_id,actor_id,kind,detail) values(p_workspace_id,tid,p_actor_id,'source_added',
  jsonb_build_object('source_url',p_data->>'source_url','discovery','ted_exact_recovery','location_verified',true,'location_state','inside','location_accuracy_km',accuracy,'location_registry',p_data->>'location_registry',
  'xml_sha256',p_data->>'original_sha256','gazette',p_data->>'original_gazette','original_offer_deadline',initial_due,'value_is_estimate',val is not null));
 if r is not null and r<>'null'::jsonb then
  result=public.apply_tender_source_revision(p_workspace_id,tid,null,initial_due,r->>'id',rev_pub,final_due,r->>'source_url',r->>'title');
  if result->>'state'<>'applied' then raise exception 'Linked revision not applied';end if;
  insert into public.tender_events(workspace_id,tender_id,actor_id,kind,detail) values(p_workspace_id,tid,p_actor_id,'ted_recovery_evidence',
   jsonb_build_object('revision',r->>'id','prior',ident,'source_url',r->>'source_url','xml_sha256',r->>'sha256','gazette',r->>'gazette'));
 end if;
 return jsonb_build_object('state','created','id',tid,'offer_deadline',final_due);
end $$;
revoke all on function public.admit_ted_recovery(uuid,uuid,timestamptz,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.admit_ted_recovery(uuid,uuid,timestamptz,timestamptz,jsonb) to service_role;
