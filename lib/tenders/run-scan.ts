import "server-only";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { defaults, distanceKm, externalLink, warsawSlot } from "./policy";
import { matchesTenderIndustry } from "./industries";
import { fetchTenderFeeds } from "./scanner";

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
export function tenderScanDistance(distance: number | null, radius: number, accuracy: number | null){
  if(distance===null)return "unknown";
  const margin=accuracy??0;
  if(distance>radius+margin)return "outside";
  if(margin>0&&distance+margin>=radius)return "borderline";
  return "inside";
}
async function event(db: Database, workspaceId: string, tenderId: string, kind: string, detail: object) {
  const { error } = await db.from("tender_events").insert({ workspace_id: workspaceId, tender_id:tenderId, kind,detail });
  if (error) throw error;
}
export async function runTenderScan(input:{workspaceId:string;settings:ScanSettings; mode:"daily"|"manual"; now?:Date; feeds?:Feeds; loadFeeds?:()=>Promise<Feeds>}) {
  const {workspaceId, settings, mode} = input;
  const now = input.now ?? new Date();
  const db = createServiceSupabaseClient();
  const runKey = mode === "daily" ? `daily:${warsawSlot(now).date}` : `manual:${Math.floor(now.valueOf()/120000)}`;
  const claim = await db.from("tender_scan_runs").insert({workspace_id: workspaceId, run_key:runKey,status:"running"}).select("id").single();
  if (claim.error?.code === "23505") {
    const current=await db.from("tender_scan_runs").select("id,status,summary,created_at").eq("workspace_id",workspaceId).eq("run_key",runKey).maybeSingle();
    if (current.error) throw current.error;
    return { status: current.data?.status ?? "running", deduplicated:true, summary:current.data?.summary ?? {} };
  }
  if (claim.error || !claim.data) throw claim.error ?? new Error("Nie rozpoczęto skanu.");
  const runId = claim.data.id as string;
  let created=0, updated=0, unknown=0, borderline=0, unknownDeferred=0, outside=0, filtered=0, unmatchedUpdates=0, failed=0, duplicate=0;
  let sourceResults:Feeds["sources"]=[];
  let geocoding:Feeds["geocoding"];
  let status:"ok"|"partial"|"error"="error";
  try {
    const feeds=input.feeds ?? await (input.loadFeeds ? input.loadFeeds() : fetchTenderFeeds({now,sources:settings.sources,geocodeRelevant:n=>isTenderRelevant(n,settings.keywords,settings.industries)}));
    sourceResults=feeds.sources;geocoding=feeds.geocoding;
    const validLink=(u?:string)=>u?externalLink(u):null;
    const sorted = [...feeds.notices].sort((a,b)=>Number(Boolean(a.is_update))-Number(Boolean(b.is_update)) ||
      (Date.parse(a.published_at ?? "") || 0)-(Date.parse(b.published_at ?? "") || 0));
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
        if(due && Date.parse(due)<=now.valueOf()){filtered++;continue;}
        const latitude=typeof n.latitude==="number"&&Number.isFinite(n.latitude)&&Math.abs(n.latitude)<=90?n.latitude:null;
        const longitude=typeof n.longitude==="number"&&Number.isFinite(n.longitude)&&Math.abs(n.longitude)<=180?n.longitude:null;
        const complete = latitude!==null && longitude!==null;
        const range = complete?distanceKm(settings.center_lat,settings.center_lon,latitude,longitude):null;
        const accuracy = complete && typeof n.location_accuracy_km==="number" &&
          Number.isFinite(n.location_accuracy_km) && n.location_accuracy_km>=0 ? n.location_accuracy_km : null;
        const locationState=tenderScanDistance(range,settings.radius_km,accuracy);
        if(locationState==="outside"){outside++;continue;}
        if(locationState==="unknown"&&unknown>=25){unknownDeferred++;continue;}
        const acceptedDistance=locationState==="inside"?range:null;
        const ref=n.reference?.trim().slice(0,200) || null;
        if(ref&&n.buyer){
          const cross=await db.from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("reference",ref)
            .eq("buyer",n.buyer.trim().slice(0,250)).limit(1);
          if(cross.error) throw cross.error;
          if(cross.data?.length){duplicate++;continue;}
        }
        const insert=await db.from("tender_cases").insert({workspace_id:workspaceId,title:n.title.trim().slice(0,350),
          reference:ref,buyer:n.buyer?.trim().slice(0,250)||null,source,source_url:sourceUrl,procedure_url:validLink(n.procedure_url),
          external_id:ext,revision_key:n.revision_key??null,work_location:n.work_location?.trim().slice(0,250)||null,
          latitude:complete?latitude:null,longitude:complete?longitude:null,location_accuracy_km:accuracy,distance_km:acceptedDistance,offer_deadline:due,published_at:asDate(n.published_at),
          status:"new"}).select("id,source,external_id,reference,revision_key,status,offer_deadline,published_at").single<CaseRecord>();
        if(insert.error?.code==="23505"){duplicate++;continue;}
        if(insert.error||!insert.data)throw insert.error??new Error("Nie udało się dodać ogłoszenia.");
        await event(db,workspaceId,insert.data.id,"source_added",{source_url:sourceUrl,location_verified:locationState==="inside",
          location_state:locationState,location_accuracy_km:accuracy,location_registry:n.location_registry??null});
        trackedById.set(`${source}:${ext}`,insert.data);
        if(ref){const key=`${source}:${ref}`;trackedByRef.set(key,trackedByRef.has(key)?null:insert.data);}
        created++; if(locationState==="unknown")unknown++; if(locationState==="borderline")borderline++;
      }catch{ failed++; }
    }
    const successfulSources=sourceResults.filter(s=>s.status==="ok"||s.status==="partial").length;
    status=successfulSources===0?"error":failed||sourceResults.some(s=>s.status!=="ok")?"partial":"ok";
  }catch{status="error";}
  const summary={created,updated,unknown,borderline,unknownDeferred,outside,filtered,unmatchedUpdates,failed,duplicate,sources:sourceResults,geocoding,mode, day:warsawSlot(now).date};
  const done=await db.from("tender_scan_runs").update({status,summary,finished_at:new Date().toISOString()})
    .eq("workspace_id",workspaceId).eq("id",runId);
  if(done.error)throw done.error;
  return {status,summary};
}
export function emptyScanSettings(workspaceId: string) {return {...defaults,workspace_id:workspaceId};}
