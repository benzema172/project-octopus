-- Individually selected BZP recovery only. Global manual request budget,
-- separate from automated scans; no cron, external calls or backfill in SQL.
create table public.tender_bzp_recovery_budget(
 singleton boolean primary key default true check(singleton),
 claimed_at timestamptz not null
);
alter table public.tender_bzp_recovery_budget enable row level security;
revoke all on public.tender_bzp_recovery_budget from public,anon,authenticated,service_role;
grant select,insert,update on public.tender_bzp_recovery_budget to service_role;
create function public.claim_bzp_exact_recovery(p_workspace_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare at_now timestamptz:=clock_timestamp(); local_time time; prior timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended('tender-bzp-exact-recovery-budget',0));
 if not exists(select 1 from public.tender_settings s where s.workspace_id=p_workspace_id and s.enabled and 'bzp'=any(s.sources)) then return jsonb_build_object('state','profile');end if;
 local_time=(at_now at time zone 'Europe/Warsaw')::time;
 if local_time between time '19:45' and time '20:30' or exists(select 1 from public.tender_scan_runs r where r.status='running' and r.created_at>at_now-interval '5 minutes') then
  return jsonb_build_object('state','scan_window');
 end if;
 select claimed_at into prior from public.tender_bzp_recovery_budget where singleton;
 -- At most five exact BZP requests per preview or confirmation. Single
 -- global slot/minute, no hidden retries; avoid provider scan overlap.
 if prior is not null and prior>at_now-interval '60 seconds' then return jsonb_build_object('state','cooldown');end if;
 insert into public.tender_bzp_recovery_budget(singleton,claimed_at) values(true,at_now) on conflict(singleton) do update set claimed_at=excluded.claimed_at;
 return jsonb_build_object('state','claimed');
end $$;
revoke all on function public.claim_bzp_exact_recovery(uuid) from public,anon,authenticated;
grant execute on function public.claim_bzp_exact_recovery(uuid) to service_role;

-- Admission only after authenticated operator preview and explicit confirmation.
-- Re-check the saved profile and exact identity under the queue lock. All
-- linked revisions and source evidence are in the same transaction.
create function public.admit_bzp_recovery(p_workspace_id uuid,p_actor_id uuid,p_settings_version timestamptz,p_now timestamptz,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.tender_settings%rowtype; r jsonb; tid uuid; prior_ids uuid[]; initial_due timestamptz; final_due timestamptz;
 pub timestamptz; rev_pub timestamptz; previous_pub timestamptz; before_due timestamptz; after_due timestamptz; chain_due timestamptz; expected_revision text;
 lat double precision; lon double precision; accuracy numeric; dist numeric; ident text; ref text; result jsonb; original_url text; registry text; parcel jsonb;
 seen text[]:='{}';
begin
 if p_actor_id is null or p_now is null or p_settings_version is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>16000 then raise exception 'Invalid BZP recovery';end if;
 ident=p_data->>'external_id';ref=p_data->>'reference';original_url=p_data->>'source_url';registry=p_data->>'location_registry';
 if coalesce(ident,'') !~ '^[0-9]{4}/BZP [0-9]{8}/01$' or coalesce(ref,'') !~* '^ocds-148610-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or (p_data->>'procedure_url') is distinct from ('https://ezamowienia.gov.pl/mp-client/search/list/'||ref)
 or coalesce(original_url,'') !~* '^https://ezamowienia\.gov\.pl/mo-client-board/bzp/notice-details/id/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 or coalesce(p_data->>'original_sha256','') !~ '^[a-f0-9]{64}$'
 or coalesce(length(p_data->>'title'),0) not between 1 and 350 or coalesce(length(p_data->>'buyer'),0) not between 1 and 250
 or coalesce(length(p_data->>'work_location'),0) not between 1 and 250
 or coalesce(registry,'') !~ '^GUGiK (PRNG|ULDK / EGiB)' then raise exception 'Invalid BZP original evidence';end if;
 initial_due=(p_data->>'original_deadline')::timestamptz;final_due=(p_data->>'effective_deadline')::timestamptz;pub=(p_data->>'published_at')::timestamptz;
 lat=(p_data->>'latitude')::double precision;lon=(p_data->>'longitude')::double precision;accuracy=(p_data->>'location_accuracy_km')::numeric;dist=(p_data->>'distance_km')::numeric;
 if initial_due is null or final_due is null or pub is null or pub>p_now or initial_due<=pub or lat is null or lat not between 49 and 55 or lon is null or lon not between 14 and 25
 or accuracy is null or accuracy not between 0.05 and 50 or dist is null or dist<0 or jsonb_typeof(p_data->'revisions') is distinct from 'array' or jsonb_array_length(p_data->'revisions')>4 then raise exception 'Invalid BZP bounded evidence';end if;
 parcel=p_data->'parcel';
 if registry like 'GUGiK ULDK / EGiB; %' then
  if jsonb_typeof(parcel) is distinct from 'object' or coalesce(parcel->>'id','') !~ '^[0-9]{6}_[1-9]\.[0-9]{4}(\.AR_[0-9]{1,4})?\.[0-9]{1,6}(/[0-9]{1,6})?$'
   or registry is distinct from 'GUGiK ULDK / EGiB; '||(parcel->>'id') or coalesce(parcel->>'sha256','') !~ '^[a-f0-9]{64}$'
   or coalesce(parcel->>'sourceUrl','') !~ '^https://uldk\.gugik\.gov\.pl/\?request=GetParcelByIdOrNr&id=' then raise exception 'Invalid parcel evidence';end if;
 elsif parcel is not null and parcel<>'null'::jsonb then raise exception 'Mismatched parcel evidence';
 end if;
 chain_due=initial_due;previous_pub=pub;
 for r in select value from jsonb_array_elements(p_data->'revisions') loop
  rev_pub=(r->>'publishedAt')::timestamptz;before_due=(r->>'before')::timestamptz;after_due=(r->>'after')::timestamptz;
  if jsonb_typeof(r)<>'object' or coalesce(r->>'id','') !~ '^[0-9]{4}/BZP [0-9]{8}/01$' or (r->>'prior') is distinct from ident or r->>'id'=ident or (r->>'id')=any(seen)
   or coalesce(r->>'sourceUrl','') !~* '^https://ezamowienia\.gov\.pl/mo-client-board/bzp/notice-details/id/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
   or coalesce(r->>'sha256','') !~ '^[a-f0-9]{64}$' or r->>'scopeReviewRequired' is distinct from 'false' or rev_pub is null or rev_pub<=previous_pub or rev_pub>p_now
   or (before_due is null)<>(after_due is null) or (before_due is not null and (before_due is distinct from chain_due or after_due<=rev_pub)) then raise exception 'Invalid BZP linked revision';end if;
  seen=array_append(seen,r->>'id');chain_due=coalesce(after_due,chain_due);previous_pub=rev_pub;
 end loop;
 if chain_due is distinct from final_due then raise exception 'Invalid BZP final deadline';end if;
 if final_due<=p_now then return jsonb_build_object('state','expired');end if;
 perform pg_advisory_xact_lock(hashtextextended('tender-deferred:'||p_workspace_id::text,0));
 select * into s from public.tender_settings where workspace_id=p_workspace_id for update;
 if not found or s.updated_at is distinct from p_settings_version or not s.enabled or not ('bzp'=any(s.sources)) or s.radius_km not between 1 and 60
 or abs(s.center_lat-52.808)>0.003 or abs(s.center_lon-17.199)>0.004 or dist+accuracy>=s.radius_km
 or abs(dist-6371*2*asin(sqrt(least(1,power(sin(radians(lat-s.center_lat)/2),2)+cos(radians(s.center_lat))*cos(radians(lat))*power(sin(radians(lon-s.center_lon)/2),2)))))>0.02 then return jsonb_build_object('state','profile_changed');end if;
 select array_agg(id) into prior_ids from public.tender_cases where workspace_id=p_workspace_id and ((source='bzp' and external_id=ident) or reference=ref);
 if cardinality(prior_ids)=1 then return jsonb_build_object('state','existing','id',prior_ids[1]);end if;
 if cardinality(prior_ids)>1 then return jsonb_build_object('state','conflict');end if;
 if exists(select 1 from public.tender_deferred_discovery d where d.workspace_id=p_workspace_id and d.source='bzp' and (d.external_id=ident or d.notice->>'reference'=ref)) then return jsonb_build_object('state','deferred');end if;
 insert into public.tender_cases(workspace_id,title,reference,buyer,work_location,latitude,longitude,distance_km,location_accuracy_km,source,source_url,procedure_url,external_id,status,published_at,offer_deadline,
  location_review_status,location_review_reason,location_review_source,location_review_attempts,location_review_checked_at)
 values(p_workspace_id,p_data->>'title',ref,p_data->>'buyer',p_data->>'work_location',lat,lon,dist,accuracy,'bzp',original_url,p_data->>'procedure_url',ident,'new',pub,initial_due,
  'located','Zweryfikowana miejscowość lub działka robót; punkt orientacyjny z buforem.',left(registry,350),1,p_now)
 on conflict do nothing returning id into tid;
 if tid is null then return jsonb_build_object('state','conflict');end if;
 insert into public.tender_events(workspace_id,tender_id,actor_id,kind,detail) values(p_workspace_id,tid,p_actor_id,'source_added',
  jsonb_build_object('source_url',original_url,'discovery','bzp_exact_recovery','location_verified',true,'location_state','inside','location_accuracy_km',accuracy,'location_registry',registry,
  'json_sha256',p_data->>'original_sha256','original_offer_deadline',initial_due,'api_effective_deadline',final_due,'parcel',parcel));
 chain_due=initial_due;
 for r in select value from jsonb_array_elements(p_data->'revisions') loop
  rev_pub=(r->>'publishedAt')::timestamptz;after_due=(r->>'after')::timestamptz;
  result=public.apply_tender_source_revision(p_workspace_id,tid,expected_revision,chain_due,r->>'id',rev_pub,after_due,r->>'sourceUrl',p_data->>'title');
  if result->>'state'<>'applied' then raise exception 'Linked BZP revision not applied';end if;
  expected_revision=r->>'id';chain_due=coalesce(after_due,chain_due);
  insert into public.tender_events(workspace_id,tender_id,actor_id,kind,detail) values(p_workspace_id,tid,p_actor_id,'bzp_recovery_evidence',
   jsonb_build_object('revision',r->>'id','prior',ident,'source_url',r->>'sourceUrl','json_sha256',r->>'sha256','before',r->>'before','after',r->>'after'));
 end loop;
 return jsonb_build_object('state','created','id',tid,'offer_deadline',final_due);
end $$;
revoke all on function public.admit_bzp_recovery(uuid,uuid,timestamptz,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.admit_bzp_recovery(uuid,uuid,timestamptz,timestamptz,jsonb) to service_role;
