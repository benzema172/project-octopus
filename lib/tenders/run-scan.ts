import "server-only";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { defaults, distanceKm, externalLink, warsawSlot, tenderScanDistance } from "./policy";
import { matchesTenderIndustry } from "./industries";
import { fetchTenderFeeds,localityPriority } from "./scanner";
import { isBzpProvince,type BzpProvince } from "./bzp-regions";
import { enrichStoredTenderValues,noticeValuePatch } from "./tender-value-enrichment";
import { reviewPatch,reviewPendingLocations,EMPTY_LOCATION_REVIEW,type LocationReviewSummary } from "./location-review";

type Feeds = Awaited<ReturnType<typeof fetchTenderFeeds>>;
type Notice = Feeds["notices"][number];
export type ScanSettings = typeof defaults & { workspace_id?: string };
type CaseRecord = { id: string; source: string; external_id: string; revision_key: string | null; status: string; offer_deadline: string | null; reference: string | null; published_at: string | null };
type Database = ReturnType<typeof createServiceSupabaseClient>;

function asDate(value: string | undefined) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}
export function isTenderRelevant(notice: Pick<Notice,"title"|"cpv">, keywords: readonly string[], industries?: readonly string[]) {
  return matchesTenderIndustry(notice, industries, keywords);
}
export { tenderScanDistance } from "./policy";
async function event(db: Database, workspaceId: string, tenderId: string, kind: string, detail: object) {
  const { error } = await db.from("tender_events").insert({ workspace_id: workspaceId, tender_id:tenderId, kind,detail });
  if (error) throw error;
}
export async function runTenderScan(input:{workspaceId:string;settings:ScanSettings; mode:"daily"|"manual"|"repair"|"regional"; regionalProvince?:BzpProvince; now?:Date; feeds?:Feeds; loadFeeds?:()=>Promise<Feeds>; reprocessExisting?:boolean}) {
  const {workspaceId, settings, mode} = input;
  const now = input.now ?? new Date();
  const db = createServiceSupabaseClient();
  const province=input.regionalProvince;
  if(mode==="regional"&&(!isBzpProvince(province)||!settings.sources.includes("bzp")))throw new Error("Wybierz obsługiwane województwo i włącz BZP.");
  // Separate regional runs from normal pulls, guard against rapid consecutive
  // requests in the same workspace and the regular 20:00 provider window.
  if(mode==="regional"){
    if(warsawSlot(now).hour===20)return {status:"skipped",summary:{mode,province,reason:"daily_window"}};
    const recent=await db.from("tender_scan_runs").select("id").eq("workspace_id",workspaceId).gte("created_at",new Date(now.valueOf()-120_000).toISOString()).limit(1);
    if(recent.error)throw recent.error;
    if(recent.data?.length)return {status:"skipped",summary:{mode,province,reason:"provider_cooldown"}};
  }
  const runKey = mode === "manual" ? `manual:${Math.floor(now.valueOf()/120000)}` : mode==="regional"?`regional:${province}:${warsawSlot(now).date}`:`${mode}:${warsawSlot(now).date}`;
  const claim = await db.from("tender_scan_runs").insert({workspace_id: workspaceId, run_key:runKey,status:"running"}).select("id").single();
  if (claim.error?.code === "23505") {
    const current=await db.from("tender_scan_runs").select("id,status,summary,created_at").eq("workspace_id",workspaceId).eq("run_key",runKey).maybeSingle();
    if (current.error) throw current.error;
    return { status: current.data?.status ?? "running", deduplicated:true, summary:current.data?.summary ?? {} };
  }
  if (claim.error || !claim.data) throw claim.error ?? new Error("Nie rozpoczęto skanu.");
  const runId = claim.data.id as string;
  let created=0, updated=0, valueUpdated=0, geolocationUpdated=0, unknown=0, borderline=0, confirmedInside=0, unknownDeferred=0, outside=0, filtered=0, unmatchedUpdates=0, failed=0, duplicate=0;
  let sourceResults:Feeds["sources"]=[];
  let geocoding:Feeds["geocoding"];
  let locationReview:LocationReviewSummary|undefined;
  let status:"ok"|"partial"|"error"="error";
  try {
    const feeds=input.feeds ?? await (input.loadFeeds ? input.loadFeeds() : fetchTenderFeeds({now,sources:settings.sources,...(mode==="regional"&&{regionalProvince:province}),geocodeRelevant:n=>isTenderRelevant(n,settings.keywords,settings.industries),geocodePriority:n=>localityPriority(n,[settings])}));
    sourceResults=feeds.sources;geocoding=feeds.geocoding;
    try{valueUpdated=await enrichStoredTenderValues(db,workspaceId,feeds.notices,now);}catch{failed++;}
    const validLink=(u?:string)=>u?externalLink(u):null;
    const sorted = [...feeds.notices].sort((a,b)=>Number(Boolean(a.is_update))-Number(Boolean(b.is_update)) ||
      (Date.parse(a.published_at ?? "") || 0)-(Date.parse(b.published_at ?? "") || 0));
    // A regional historical notice is eligible only with an actual future offer
    // deadline; a newer explicitly linked update may legitimately extend it.
    const latestDeadlineByRef=new Map<string,{published:number;due:string}>();
    if(mode==="regional")for(const n of sorted){if(!n.is_update||!n.reference)continue;const due=asDate(n.offer_deadline),pub=asDate(n.published_at);if(!due||!pub)continue;const key=`${n.source}:${n.reference.trim()}`,stamp=Date.parse(pub);if(stamp>=(latestDeadlineByRef.get(key)?.published??0))latestDeadlineByRef.set(key,{published:stamp,due});}
    const trackedById=new Map<string,CaseRecord>(), trackedByRef=new Map<string,CaseRecord|null>();
    const sourceList=[...new Set(sorted.filter(n=>n.is_update).map(n=>n.source))];
    for(const source of sourceList){
      const group=sorted.filter(n=>n.is_update&&n.source===source);
      for(const field of ["external_id","reference"] as const){
        const values=[...new Set(group.map(n=>field==="external_id"?n.prior_external_id:n.reference)
          .filter((v):v is string=>Boolean(v)).map(v=>v.trim().slice(0,200)).filter(Boolean))];
        for(let i=0;i<values.length;i+=40){
          const rows=await db.from("tender_cases").select("id,source,external_id,reference,revision_key,status,offer_deadline,published_at")
            .eq("workspace_id",workspaceId).eq("source",source).in(field,values.slice(i,i+40)).returns<CaseRecord[]>();
          if(rows.error)throw rows.error;
          for(const row of rows.data??[]){
            trackedById.set(`${source}:${row.external_id}`,row);
            if(row.reference&&field==="reference"){
              const key=`${source}:${row.reference}`;
              trackedByRef.set(key,trackedByRef.has(key)?null:row);
            }
          }
        }
      }
    }
    // Existing unlocated NEW cases can be promoted when a later official feed
    // resolves their worksite. Query only exact source IDs with coordinates.
    const existingGeo=new Map<string,{id:string;latitude:number|null;longitude:number|null;status:string;updated_at?:string;location_review_attempts?:number;location_review_source?:string|null}>();
    for(const source of [...new Set(sorted.filter(n=>!n.is_update&&n.latitude!==undefined&&n.longitude!==undefined).map(n=>n.source))]){
      const ids=[...new Set(sorted.filter(n=>n.source===source&&!n.is_update&&n.latitude!==undefined&&n.longitude!==undefined).map(n=>n.external_id.trim().slice(0,200)))];
      for(let i=0;i<ids.length;i+=40){const result=await db.from("tender_cases").select("id,external_id,status,updated_at,latitude,longitude,location_review_attempts,location_review_source").eq("workspace_id",workspaceId).eq("source",source).in("external_id",ids.slice(i,i+40));if(result.error)throw result.error;for(const row of result.data??[])existingGeo.set(`${source}:${row.external_id}`,row);}
    }
    const seen=new Set<string>();
    for(const n of sorted) {
      try {
        const ext = n.external_id?.trim().slice(0,200);
        const source = n.source?.trim().slice(0,32);
        const sourceUrl = validLink(n.source_url);
        if (!ext || !source || !sourceUrl || !n.title?.trim()) { failed++; continue; }
        const identity = `${source}:${ext}:${n.revision_key ?? ""}`;
        if (seen.has(identity)) { duplicate++; continue; }
        seen.add(identity);
        if(n.is_update){
          const ref=n.reference?.trim().slice(0,200);
          const prior=n.prior_external_id?.trim().slice(0,200);
          const existing=(prior?trackedById.get(`${source}:${prior}`):undefined)??(ref?trackedByRef.get(`${source}:${ref}`):undefined);
          if(!existing){unmatchedUpdates++;continue;}
          const rev=n.revision_key ?? ext;
          if(!rev || rev===existing.revision_key){duplicate++;continue;}
          // Keep the entire revision history searchable. A repeated earlier revision
          // from the overlap window must not roll the current deadline backwards.
          const prevEvents = await db.from("tender_events").select("id,created_at")
            .eq("workspace_id",workspaceId).eq("tender_id",existing.id).eq("kind","source_change")
            .eq("detail->>revision",rev).limit(1);
          if(prevEvents.error) throw prevEvents.error;
          if(prevEvents.data?.length) {duplicate++;continue;}
          const mostRecent = await db.from("tender_events").select("detail").eq("workspace_id",workspaceId)
            .eq("tender_id",existing.id).eq("kind","source_change").order("created_at",{ascending:false}).limit(1).maybeSingle();
          if(mostRecent.error)throw mostRecent.error;
          const pub=asDate(n.published_at);
          const priorPub=mostRecent.data?.detail?.published_at as string|undefined ?? existing.published_at;
          if(!pub || (priorPub&&Date.parse(pub)<Date.parse(priorPub))){duplicate++;continue;}
          const next = asDate(n.offer_deadline);
          // An update with no deadline does not erase it or touch questions/site visit.
          const change = await db.from("tender_cases").update({revision_key:rev,...(next?{offer_deadline:next}:{})})
            .eq("workspace_id",workspaceId).eq("id",existing.id).select("id").single();
          if(change.error)throw change.error;
          await event(db,workspaceId,existing.id,"source_change",{revision:rev,published_at:pub,source_url:sourceUrl,
            old_deadline:existing.offer_deadline,new_deadline:next ?? existing.offer_deadline,title:n.title,may_change_scope:true});
          existing.revision_key=rev;
          if(next)existing.offer_deadline=next;
          updated++;continue;
        }
        if(!isTenderRelevant(n,settings.keywords,settings.industries)){filtered++;continue;}
        const due = asDate(n.offer_deadline);
        const extended=mode==="regional"&&n.reference?latestDeadlineByRef.get(`${source}:${n.reference.trim()}`):undefined;
        const eligibleDue=extended&&extended.published>=Date.parse(n.published_at??"")?extended.due:due;
        if((mode==="regional"&&!eligibleDue)||(eligibleDue&&Date.parse(eligibleDue)<=now.valueOf())){filtered++;continue;}
        const latitude=typeof n.latitude==="number"&&Number.isFinite(n.latitude)&&Math.abs(n.latitude)<=90?n.latitude:null;
        const longitude=typeof n.longitude==="number"&&Number.isFinite(n.longitude)&&Math.abs(n.longitude)<=180?n.longitude:null;
        const complete = latitude!==null && longitude!==null;
        const range = complete?distanceKm(settings.center_lat,settings.center_lon,latitude,longitude):null;
        const accuracy = complete && typeof n.location_accuracy_km==="number" &&
          Number.isFinite(n.location_accuracy_km) && n.location_accuracy_km>=0 ? n.location_accuracy_km : null;
        const locationState=tenderScanDistance(range,settings.radius_km,accuracy);
        const acceptedDistance=locationState==="inside"?range:null;
        const old=existingGeo.get(`${source}:${ext}`);
        if(old){
          if(old.status==="new"&&old.updated_at&&!old.location_review_source?.startsWith("ręczna ")&&old.latitude===null&&old.longitude===null&&complete&&accuracy!==null){
            const change=await db.from("tender_cases").update({work_location:n.work_location?.trim().slice(0,250)||null,latitude,longitude,location_accuracy_km:accuracy,distance_km:acceptedDistance,...reviewPatch(n,now,old.location_review_attempts??0)}).eq("workspace_id",workspaceId).eq("id",old.id).eq("status","new").eq("updated_at",old.updated_at).is("latitude",null).is("longitude",null).select("id").maybeSingle();
            if(change.error)throw change.error;
            if(change.data){await event(db,workspaceId,old.id,"location_enriched",{source_url:sourceUrl,location_state:locationState,location_accuracy_km:accuracy,location_registry:n.location_registry??null});geolocationUpdated++;}
          }
          duplicate++;continue;
        }
        if(locationState==="outside"){outside++;continue;}
        // Do not turn a nationwide unresolved notice into a local opportunity.
        // Only a candidate with a plausible locality hint can join review.
        // The dashboard separates these from verified in-radius results.
        if(locationState==="unknown"&&((!n.locality_query&&n.location_review_status!=="multi_site"&&n.location_review_status!=="area")||localityPriority(n,[settings])<50||unknown>=25)){unknownDeferred++;continue;}
        const ref=n.reference?.trim().slice(0,200) || null;
        if(ref&&n.buyer){
          const cross=await db.from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("reference",ref)
            .eq("buyer",n.buyer.trim().slice(0,250)).limit(1);
          if(cross.error) throw cross.error;
          if(cross.data?.length){duplicate++;continue;}
        }
        const officialValue=noticeValuePatch(n,now);
        const insert=await db.from("tender_cases").insert({...(officialValue??{}),workspace_id:workspaceId,title:n.title.trim().slice(0,350),
          reference:ref,buyer:n.buyer?.trim().slice(0,250)||null,source,source_url:sourceUrl,procedure_url:validLink(n.procedure_url),
          external_id:ext,revision_key:n.revision_key??null,work_location:n.work_location?.trim().slice(0,250)||null,
          latitude:complete?latitude:null,longitude:complete?longitude:null,location_accuracy_km:accuracy,distance_km:acceptedDistance,offer_deadline:due,published_at:asDate(n.published_at),
          status:"new",...reviewPatch(n,now)}).select("id,source,external_id,reference,revision_key,status,offer_deadline,published_at").single<CaseRecord>();
        if(insert.error?.code==="23505"){duplicate++;continue;}
        if(insert.error||!insert.data)throw insert.error??new Error("Nie udało się dodać ogłoszenia.");
        await event(db,workspaceId,insert.data.id,"source_added",{source_url:sourceUrl,location_verified:locationState==="inside",
          location_state:locationState,location_accuracy_km:accuracy,location_registry:n.location_registry??null,...(officialValue&&{verified_value:officialValue}),...(mode==="regional"&&{discovery:"regional",province})});
        trackedById.set(`${source}:${ext}`,insert.data);
        if(ref){const key=`${source}:${ref}`;trackedByRef.set(key,trackedByRef.has(key)?null:insert.data);}
        created++; if(locationState==="unknown")unknown++; if(locationState==="borderline")borderline++; if(locationState==="inside")confirmedInside++;
      }catch{ failed++; }
    }
    // Resolve older, previously unlocated records from this same workspace;
    // new record review fields prevent immediately repeating the feed's lookup.
    if(input.reprocessExisting!==false){
      try{locationReview=await reviewPendingLocations({db,workspaceId,settings,now,notices:feeds.notices});geolocationUpdated+=locationReview.located;}
      catch{locationReview={...EMPTY_LOCATION_REVIEW,failed:1};}
    }
    const successfulSources=sourceResults.filter(s=>s.status==="ok"||s.status==="partial").length;
    status=successfulSources===0?"error":failed||locationReview?.failed||sourceResults.some(s=>s.status!=="ok")?"partial":"ok";
  }catch{status="error";}
  const summary={created,updated,valueUpdated,geolocationUpdated,confirmedInside,unknown,borderline,unknownDeferred,outside,filtered,unmatchedUpdates,failed,duplicate,sources:sourceResults,geocoding,...(locationReview&&{locationReview}),mode, ...(province&&mode==="regional"&&{province}), day:warsawSlot(now).date};
  const done=await db.from("tender_scan_runs").update({status,summary,finished_at:new Date().toISOString()})
    .eq("workspace_id",workspaceId).eq("id",runId);
  if(done.error)throw done.error;
  return {status,summary};
}
export function emptyScanSettings(workspaceId: string) {return {...defaults,workspace_id:workspaceId};}
