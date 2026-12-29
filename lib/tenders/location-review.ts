import "server-only";
import type { createServiceSupabaseClient } from "@/lib/supabase/service";
import { distanceKm,tenderScanDistance } from "./policy";
import { parseWorksiteSet } from "./worksite-set";
import { extractWorksite,type LocationReviewStatus } from "./worksite";
import { enrichLocalities,validAddressQuery,parseLocalityQuery } from "./geocode";
import type {TenderFeedNotice} from "./scanner";
import type {ScanSettings} from "./run-scan";

type Db=ReturnType<typeof createServiceSupabaseClient>;
type ReviewFields=Pick<TenderFeedNotice,"worksite_set"|"address_query"|"address_attempted"|"locality_attempted"|"location_lookup_deferred"|"address_resolution"|"work_location"|"latitude"|"longitude"|"location_accuracy_km"|"location_registry"|"locality_query"|"location_review_status"|"location_review_reason"|"location_review_source"|"location_review_candidates">;
export type LocationReviewSummary={checked:number;located:number;inside:number;borderline:number;outside:number;ambiguous:number;multi_site:number;area:number;missing:number;pending:number;provider_error:number;failed:number;budgetDeferred:number;geocoding?:Awaited<ReturnType<typeof enrichLocalities>>};
export const ORIGINAL_QUALIFIED_LOCATION_SOURCE="oryginał BZP – kwalifikator miejsca robót";
export const EMPTY_LOCATION_REVIEW:LocationReviewSummary={checked:0,located:0,inside:0,borderline:0,outside:0,ambiguous:0,multi_site:0,area:0,missing:0,pending:0,provider_error:0,failed:0,budgetDeferred:0};
const isBudgetDeferred=(n:ReviewFields)=>n.location_lookup_deferred===true&&!n.address_attempted&&!n.locality_attempted;
export function reviewPatch(n:ReviewFields,now:Date,priorAttempts=0){
  const coordinates=typeof n.latitude==="number"&&Number.isFinite(n.latitude)&&typeof n.longitude==="number"&&Number.isFinite(n.longitude)&&typeof n.location_accuracy_km==="number"&&Number.isFinite(n.location_accuracy_km)&&n.latitude>=49&&n.latitude<=55&&n.longitude>=14&&n.longitude<=25&&n.location_accuracy_km>=0;
  let status:LocationReviewStatus=coordinates?"located":n.location_review_status==="located"?"missing":n.location_review_status??"pending";
  const budgetDeferred=isBudgetDeferred(n);
  const attempts=Math.min(20,Math.max(0,priorAttempts)+(budgetDeferred?0:1));
  // Pending due to a bounded budget is revisited in oldest-first order; an
  // actual provider outage gets exponential backoff and eventually manual review.
  const exhausted=!budgetDeferred&&((status==="provider_error"&&attempts>=6)||(status==="pending"&&attempts>=12));
  if(exhausted)status="missing";
  const address=validAddressQuery(n.address_query)?n.address_query:null;
  const approximateAddress=Boolean(address&&coordinates&&n.location_accuracy_km!>0.1&&!["matched","rejected","not_needed"].includes(n.address_resolution??"")&&(budgetDeferred||attempts<6));
  const retryMs=status==="pending"?2*60*60_000:status==="provider_error"||approximateAddress&&n.address_resolution==="provider_error"?Math.min(7*86400_000,6*3600_000*2**Math.max(0,attempts-1)):approximateAddress?2*60*60_000:null;
  const reason=exhausted?"Limit faktycznych prób ustalenia miejscowości; sprawdź oficjalny adres robót.":budgetDeferred?"Oczekuje na kolejkę rejestru; nie wykonano próby odczytu.":n.location_review_reason??(coordinates?"Urzędowy punkt miejscowości; lokalizacja przybliżona.":"Oczekuje na ścisłą weryfikację miejscowości robót.");
  return {location_review_status:status,location_review_reason:reason.slice(0,600),location_review_source:(n.location_review_source??n.location_registry??"").slice(0,350)||null,
    location_review_candidates:typeof n.location_review_candidates==="number"&&Number.isInteger(n.location_review_candidates)&&n.location_review_candidates>=0?n.location_review_candidates:null,
    worksite_set:!coordinates&&["multi_site","area"].includes(status)?parseWorksiteSet(n.worksite_set):null,location_review_address:address,location_review_attempts:attempts,location_review_checked_at:now.toISOString(),location_review_next_at:retryMs===null?null:new Date(now.valueOf()+retryMs).toISOString()};
}
type PendingRow={id:string;title:string;source:string;external_id:string;work_location:string|null;source_url:string|null;updated_at:string;location_review_attempts:number;location_review_source:string|null;location_review_address:unknown;latitude:number|null;longitude:number|null;location_accuracy_km:number|null;location_review_reason:string|null};
export async function reviewPendingLocations(input:{db:Db;workspaceId:string;settings:ScanSettings;now:Date;notices:TenderFeedNotice[];geocodeFetch?:typeof fetch;maxRows?:number;maxLookups?:number;maxAddressLookups?:number}):Promise<LocationReviewSummary>{
  const {db,workspaceId,settings,now}=input;
  const summary={...EMPTY_LOCATION_REVIEW};
  const selected=await db.from("tender_cases").select("id,title,source,external_id,work_location,source_url,updated_at,location_review_attempts,location_review_source,location_review_address,latitude,longitude,location_accuracy_km,location_review_reason")
    .eq("workspace_id",workspaceId).eq("status","new").in("source",["bzp","ted"])
    .or("and(latitude.is.null,longitude.is.null,location_review_status.in.(pending,provider_error)),and(location_review_status.eq.located,location_accuracy_km.gt.0.1,location_review_address.not.is.null,location_review_next_at.not.is.null)").or(`location_review_next_at.is.null,location_review_next_at.lte.${now.toISOString()}`)
    .order("location_review_checked_at",{ascending:true,nullsFirst:true}).limit(Math.max(1,Math.min(50,input.maxRows??50))).returns<PendingRow[]>();
  if(selected.error)throw selected.error;
  const feeds=new Map(input.notices.filter(n=>!n.is_update).map(n=>[`${n.source}:${n.external_id}`,n]));
  const work=(selected.data??[]).map(row=>{
    const manual=row.location_review_source?.startsWith("ręczna ");
    const feed=feeds.get(`${row.source}:${row.external_id}`);
    // Fresh original official source is more complete than a stored title. A
    // feed whose provider budget was exhausted is only attempted below if
    // it explicitly remains pending; no additional BZP/TED queries are made.
    const savedQualified=!manual&&!feed&&row.source==="bzp"&&row.location_review_source===ORIGINAL_QUALIFIED_LOCATION_SOURCE&&typeof row.work_location==="string"?parseLocalityQuery(row.work_location):null;
    const qualified=Boolean(savedQualified?.qualifiers.some(q=>q.field==="county"||q.field==="commune"));
    const evidence:ReviewFields=manual?extractWorksite({title:"",officialPlaces:row.work_location?[row.work_location]:[]}):feed?{...feed}:qualified?{work_location:row.work_location!,locality_query:row.work_location!,location_review_status:"pending",location_review_source:ORIGINAL_QUALIFIED_LOCATION_SOURCE,location_review_reason:"Oczekuje na ścisły odczyt urzędowego rejestru dla miejsca robót z oryginału BZP."}:extractWorksite({title:row.title,storedLocation:row.work_location});
    if(!manual&&!evidence.address_query&&validAddressQuery(row.location_review_address))evidence.address_query=row.location_review_address;
    // Keep an existing approximate position as a fallback; a stored full
    // address may come from an older scope that is no longer in today's feed.
    if(!manual&&Number.isFinite(row.latitude)&&Number.isFinite(row.longitude)&&Number.isFinite(row.location_accuracy_km)&&row.location_accuracy_km!>0.1&&evidence.location_accuracy_km!==0.1){
      Object.assign(evidence,{latitude:row.latitude,longitude:row.longitude,location_accuracy_km:row.location_accuracy_km,work_location:row.work_location??evidence.work_location,location_review_status:"located",location_review_source:row.location_review_source??evidence.location_review_source,location_review_reason:row.location_review_reason??evidence.location_review_reason});
    }
    if(!manual&&evidence.address_query&&evidence.latitude===undefined&&!evidence.address_attempted)evidence.location_review_status="pending";
    if(manual){delete evidence.address_query;
      // A manually entered county qualifier carries disambiguating evidence.
      // Keep that exact user label when the approximate point is resolved.
      if(evidence.location_review_status==="located"&&row.work_location&&/\b(?:powiat|pow\.)\s+/iu.test(row.work_location))evidence.work_location=row.work_location;
      evidence.location_review_source="ręczna edycja użytkownika + "+(evidence.location_review_source??"weryfikacja miejscowości");}
    return {row,evidence};
  });
  const queue=work.filter(x=>(x.evidence.location_review_status==="pending"&&x.evidence.locality_query)||x.evidence.address_query&&!x.evidence.address_attempted).map(x=>x.evidence);
  // Strictly bounded additional GUGiK calls on top of the original feed;
  // never refetch BZP/TED in this loop, and never retry terminal ambiguity.
  if(queue.length)summary.geocoding=await enrichLocalities(queue,input.geocodeFetch??fetch,Math.max(0,Math.min(6,input.maxLookups??6)),n=>typeof n.latitude==="number"&&typeof n.longitude==="number"&&typeof n.location_accuracy_km==="number"?(distanceKm(settings.center_lat,settings.center_lon,n.latitude,n.longitude)-n.location_accuracy_km<=settings.radius_km?100:0):100,Math.max(0,Math.min(5,input.maxAddressLookups??4)));
  for(const entry of work){
    const {row,evidence}=entry;
    try{
      const p=reviewPatch(evidence,now,row.location_review_attempts??0);
      const lat=evidence.latitude,lon=evidence.longitude,acc=evidence.location_accuracy_km;
      const hasPoint=p.location_review_status==="located"&&typeof lat==="number"&&typeof lon==="number"&&typeof acc==="number"&&lat>=49&&lat<=55&&lon>=14&&lon<=25&&acc>=0;
      const range=hasPoint?distanceKm(settings.center_lat,settings.center_lon,lat!,lon!):null;
      const bucket=hasPoint?tenderScanDistance(range,settings.radius_km,acc!):null;
      const previousPoint=Number.isFinite(row.latitude)&&Number.isFinite(row.longitude);
      const upgraded=previousPoint&&hasPoint&&acc===0.1&&row.location_accuracy_km!>0.1;
      const update=db.from("tender_cases").update({...p,...(evidence.work_location&&{work_location:evidence.work_location.slice(0,250)}),
        ...(hasPoint&&{latitude:lat,longitude:lon,location_accuracy_km:acc,distance_km:bucket==="inside"?range:null})})
        .eq("workspace_id",workspaceId).eq("id",row.id).eq("status","new").eq("updated_at",row.updated_at);
      const result=await (previousPoint?update.eq("latitude",row.latitude).eq("longitude",row.longitude):update.is("latitude",null).is("longitude",null)).select("id").maybeSingle();
      if(result.error)throw result.error;if(!result.data)continue; // user edited or another scan resolved it
      summary.checked++;if(isBudgetDeferred(evidence))summary.budgetDeferred++;if(!previousPoint||upgraded||p.location_review_status!=="located")summary[p.location_review_status]++;
      if(bucket==="inside"||bucket==="borderline"||bucket==="outside")summary[bucket]++;
      // A reason/timestamp is persisted directly. Audit successful points
      // only, avoiding noisy repetitive failure events.
      if(hasPoint&&(!previousPoint||upgraded)){const event=await db.from("tender_events").insert({workspace_id:workspaceId,tender_id:row.id,kind:"location_enriched",detail:{source_url:row.source_url,location_state:bucket,location_accuracy_km:acc,location_registry:evidence.location_registry??null,location_review_source:p.location_review_source,origin:upgraded?"precise_address_upgrade":"persistent_review_queue"}});if(event.error)throw event.error;}
    }catch{summary.failed++;}
  }
  return summary;
}

/** Revisit previously terminal titles when local recognition improves. This
 * is an offline pass only: no extra requests, no stored buyer address, no
 * change to active participation, amended scope or manual verification. */
export async function reviewTerminalTitleLocations(input:{db:Db;workspaceId:string;settings:ScanSettings;now:Date}){
 const {db,workspaceId,settings,now}=input;
 const result=await db.from("tender_cases").select("id,title,source_url,updated_at,work_location,location_review_status,location_review_attempts,location_review_source")
  .eq("workspace_id",workspaceId).eq("status","new").in("source",["bzp","ted"]).in("location_review_source",["tytuł ogłoszenia","opis przedmiotu zamówienia"])
  .in("location_review_status",["ambiguous","missing"]).is("latitude",null).is("longitude",null).is("worksite_set",null).is("source_revision_published_at",null)
  .gt("offer_deadline",now.toISOString()).order("offer_deadline",{ascending:true}).order("id",{ascending:true}).limit(50);
 if(result.error)throw result.error;
 const summary={checked:0,corrected:0,located:0,failed:0};
 for(const row of result.data??[]){
  summary.checked++;
  try{
   const n=extractWorksite({title:row.title});
   // A previous exact address was already rejected. Do not retry it from
   // the same saved title. Only a genuinely longer explicit name or a newly
   // recognized area/verified locality is eligible for a correction.
   const previous=(row.work_location??"").trim().toLocaleLowerCase("pl-PL"),next=(n.work_location??"").trim().toLocaleLowerCase("pl-PL");
   const fullName=Boolean(previous&&next.startsWith(previous+" ")&&next.length>previous.length&&n.location_review_source==="tytuł ogłoszenia"&&!n.address_query);
   const located=n.location_review_status==="located"&&n.latitude!==undefined&&n.longitude!==undefined&&n.location_accuracy_km!==undefined&&Boolean(n.location_registry);
   const area=n.location_review_status==="area"&&n.location_review_source==="tytuł ogłoszenia";
   if(!(area||row.location_review_source==="tytuł ogłoszenia"&&(fullName||located))||!n.work_location||n.address_query&&!located||!row.updated_at)continue;
   const p=reviewPatch({...n,...(n.location_review_status==="pending"&&{location_lookup_deferred:true})},now,row.location_review_attempts??0),range=located?distanceKm(settings.center_lat,settings.center_lon,n.latitude!,n.longitude!):null;
   const bucket=located?tenderScanDistance(range,settings.radius_km,n.location_accuracy_km!):null;
   const patch={...p,work_location:n.work_location.slice(0,250),...(located&&{latitude:n.latitude,longitude:n.longitude,location_accuracy_km:n.location_accuracy_km,distance_km:bucket==="inside"?range:null})};
   const updated=await db.from("tender_cases").update(patch).eq("workspace_id",workspaceId).eq("id",row.id).eq("status","new").eq("updated_at",row.updated_at).eq("location_review_source",row.location_review_source).is("latitude",null).is("longitude",null).is("source_revision_published_at",null).select("id").maybeSingle();
   if(updated.error)throw updated.error;if(!updated.data)continue;
   const audit=await db.from("tender_events").insert({workspace_id:workspaceId,tender_id:row.id,kind:"location_enriched",detail:{source_url:row.source_url,origin:"offline_full_title_review",previous_location:row.work_location,work_location:patch.work_location,status:p.location_review_status,location_state:bucket,location_registry:n.location_registry??null}});
   if(audit.error)throw audit.error;
   summary.corrected++;if(located)summary.located++;
  }catch{summary.failed++;}
 }
 return summary;
}
