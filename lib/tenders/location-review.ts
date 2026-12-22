import "server-only";
import type { createServiceSupabaseClient } from "@/lib/supabase/service";
import { distanceKm,tenderScanDistance } from "./policy";
import { extractWorksite,type LocationReviewStatus } from "./worksite";
import { enrichLocalities } from "./geocode";
import type {TenderFeedNotice} from "./scanner";
import type {ScanSettings} from "./run-scan";

type Db=ReturnType<typeof createServiceSupabaseClient>;
type ReviewFields=Pick<TenderFeedNotice,"work_location"|"latitude"|"longitude"|"location_accuracy_km"|"location_registry"|"locality_query"|"location_review_status"|"location_review_reason"|"location_review_source"|"location_review_candidates">;
export type LocationReviewSummary={checked:number;located:number;inside:number;borderline:number;outside:number;ambiguous:number;multi_site:number;area:number;missing:number;pending:number;provider_error:number;failed:number;geocoding?:Awaited<ReturnType<typeof enrichLocalities>>};
export const EMPTY_LOCATION_REVIEW:LocationReviewSummary={checked:0,located:0,inside:0,borderline:0,outside:0,ambiguous:0,multi_site:0,area:0,missing:0,pending:0,provider_error:0,failed:0};
export function reviewPatch(n:ReviewFields,now:Date,priorAttempts=0){
  const coordinates=typeof n.latitude==="number"&&Number.isFinite(n.latitude)&&typeof n.longitude==="number"&&Number.isFinite(n.longitude)&&typeof n.location_accuracy_km==="number"&&Number.isFinite(n.location_accuracy_km)&&n.latitude>=49&&n.latitude<=55&&n.longitude>=14&&n.longitude<=25&&n.location_accuracy_km>=0;
  let status:LocationReviewStatus=coordinates?"located":n.location_review_status==="located"?"missing":n.location_review_status??"pending";
  const attempts=Math.min(20,Math.max(0,priorAttempts)+1);
  // Pending due to a bounded budget is revisited in oldest-first order; an
  // actual provider outage gets exponential backoff and eventually manual review.
  const exhausted=(status==="provider_error"&&attempts>=6)||(status==="pending"&&attempts>=12);
  if(exhausted)status="missing";
  const retryMs=status==="pending"?2*60*60_000:status==="provider_error"?Math.min(7*86400_000,6*3600_000*2**Math.max(0,attempts-1)):null;
  const reason=exhausted?"Limit automatycznych prób ustalenia miejscowości; sprawdź oficjalny adres robót.":n.location_review_reason??(coordinates?"Urzędowy punkt miejscowości; lokalizacja przybliżona.":"Oczekuje na ścisłą weryfikację miejscowości robót.");
  return {location_review_status:status,location_review_reason:reason.slice(0,600),location_review_source:(n.location_review_source??n.location_registry??"").slice(0,350)||null,
    location_review_candidates:typeof n.location_review_candidates==="number"&&Number.isInteger(n.location_review_candidates)&&n.location_review_candidates>=0?n.location_review_candidates:null,
    location_review_attempts:attempts,location_review_checked_at:now.toISOString(),location_review_next_at:retryMs===null?null:new Date(now.valueOf()+retryMs).toISOString()};
}
type PendingRow={id:string;title:string;source:string;external_id:string;work_location:string|null;source_url:string|null;updated_at:string;location_review_attempts:number;location_review_source:string|null};
export async function reviewPendingLocations(input:{db:Db;workspaceId:string;settings:ScanSettings;now:Date;notices:TenderFeedNotice[];geocodeFetch?:typeof fetch;maxRows?:number;maxLookups?:number}):Promise<LocationReviewSummary>{
  const {db,workspaceId,settings,now}=input;
  const summary={...EMPTY_LOCATION_REVIEW};
  const selected=await db.from("tender_cases").select("id,title,source,external_id,work_location,source_url,updated_at,location_review_attempts,location_review_source")
    .eq("workspace_id",workspaceId).eq("status","new").in("source",["bzp","ted"]).is("latitude",null).is("longitude",null)
    .in("location_review_status",["pending","provider_error"]).or(`location_review_next_at.is.null,location_review_next_at.lte.${now.toISOString()}`)
    .order("location_review_checked_at",{ascending:true,nullsFirst:true}).limit(Math.max(1,Math.min(50,input.maxRows??50))).returns<PendingRow[]>();
  if(selected.error)throw selected.error;
  const feeds=new Map(input.notices.filter(n=>!n.is_update).map(n=>[`${n.source}:${n.external_id}`,n]));
  const work=(selected.data??[]).map(row=>{
    const manual=row.location_review_source?.startsWith("ręczna ");
    const feed=feeds.get(`${row.source}:${row.external_id}`);
    // Fresh original official source is more complete than a stored title. A
    // feed whose provider budget was exhausted is only attempted below if
    // it explicitly remains pending; no additional BZP/TED queries are made.
    const evidence:ReviewFields=manual?extractWorksite({title:"",officialPlaces:row.work_location?[row.work_location]:[]}):feed?{...feed}:extractWorksite({title:row.title,storedLocation:row.work_location});
    if(manual)evidence.location_review_source="ręczna edycja użytkownika + "+(evidence.location_review_source??"weryfikacja miejscowości");
    return {row,evidence};
  });
  const queue=work.filter(x=>x.evidence.location_review_status==="pending"&&x.evidence.locality_query).map(x=>x.evidence);
  // Strictly bounded additional GUGiK calls on top of the original feed;
  // never refetch BZP/TED in this loop, and never retry terminal ambiguity.
  if(queue.length)summary.geocoding=await enrichLocalities(queue,input.geocodeFetch??fetch,Math.max(0,Math.min(6,input.maxLookups??6)));
  for(const entry of work){
    const {row,evidence}=entry;
    try{
      const p=reviewPatch(evidence,now,row.location_review_attempts??0);
      const lat=evidence.latitude,lon=evidence.longitude,acc=evidence.location_accuracy_km;
      const hasPoint=p.location_review_status==="located"&&typeof lat==="number"&&typeof lon==="number"&&typeof acc==="number"&&lat>=49&&lat<=55&&lon>=14&&lon<=25&&acc>=0;
      const range=hasPoint?distanceKm(settings.center_lat,settings.center_lon,lat!,lon!):null;
      const bucket=hasPoint?tenderScanDistance(range,settings.radius_km,acc!):null;
      const result=await db.from("tender_cases").update({...p,...(evidence.work_location&&{work_location:evidence.work_location.slice(0,250)}),
        ...(hasPoint&&{latitude:lat,longitude:lon,location_accuracy_km:acc,distance_km:bucket==="inside"?range:null})})
        .eq("workspace_id",workspaceId).eq("id",row.id).eq("status","new").eq("updated_at",row.updated_at).is("latitude",null).is("longitude",null).select("id").maybeSingle();
      if(result.error)throw result.error;if(!result.data)continue; // user edited or another scan resolved it
      summary.checked++;summary[p.location_review_status]++;
      if(bucket==="inside"||bucket==="borderline"||bucket==="outside")summary[bucket]++;
      // A reason/timestamp is persisted directly. Audit successful points
      // only, avoiding noisy repetitive failure events.
      if(hasPoint){const event=await db.from("tender_events").insert({workspace_id:workspaceId,tender_id:row.id,kind:"location_enriched",detail:{source_url:row.source_url,location_state:bucket,location_accuracy_km:acc,location_registry:evidence.location_registry??null,location_review_source:p.location_review_source,origin:"persistent_review_queue"}});if(event.error)throw event.error;}
    }catch{summary.failed++;}
  }
  return summary;
}
