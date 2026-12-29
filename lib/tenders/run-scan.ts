import {officialBzpPlatformLink} from "./bzp-platform-procedure";
import "server-only";
import type {NexusSnapshot} from "./source-history";
import {captureUnmatchedUpdate,unmatchedReason,unmatchedLedger,UNMATCHED_UPDATE_LIMIT,type UnmatchedObservation} from "./unmatched-updates";
import {normalizeOriginalCpv} from "./saved-filters";
import { captureDailyOpenNexus } from "./open-nexus-daily";
import type {LocalBipRun} from "./local-bip-scan";
import {capWagrowiecScope,wagrowiecSourceScope,type LocalSourceScope} from "./wagrowiec-source-scope";
import type {PlanForecast} from "./plan-forecast";
import type {PlanDiscovery} from "./plan-discovery";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { defaults, distanceKm, externalLink, warsawSlot, tenderScanDistance } from "./policy";
import { matchesTenderIndustry } from "./industries";
import { industryHints,rankDailyHighlights,type DailyHighlight } from "./daily-brief";
import {readBuyerIdentity,sameBuyerName} from "./buyer-identity";
import {readNoticeFormalEvidence} from "./notice-formal";
import {readNoticePlanReference,readNoticePlanHint,collectNoticePlanHints,type NoticePlanHint} from "./notice-plan-references";
import { parseWorksiteSet,worksiteRanges,worksiteSetImproves } from "./worksite-set";
import { enrichLocalities,validAddressQuery } from "./geocode";
import { addressKey } from "./worksite-address";
import { fetchTenderFeeds,localityPriority } from "./scanner";
import { isBzpProvince,isRegionalWindow,DEFAULT_REGIONAL_WINDOW,regionalRunKey,regionalWindowRange,type BzpProvince,type RegionalWindow } from "./bzp-regions";
import { regionalDeadlineEvidence,regionalRevisionMatches,conflictingRevisionInstants,deadlineInstant,bzpTransitionConflict } from "./regional-deadlines";
import { enrichStoredSourceLinks } from "./source-link-enrichment";
import { enrichStoredTenderValues,noticeValuePatch } from "./tender-value-enrichment";
import { deferredKey,deferredSnapshot,deferredAmendments,plausibleDeferredWorksite,plausibleMunicipalWorksite,corroboratedBzpArea,DEFERRED_ADMISSION_LIMIT,DEFERRED_REPLAY_LIMIT,type DeferredEntry,type DeferredClaim,type DeferredKnown } from "./deferred-review";
import { reviewPatch,reviewPendingLocations,reviewTerminalTitleLocations,EMPTY_LOCATION_REVIEW,type LocationReviewSummary } from "./location-review";

type Feeds = Awaited<ReturnType<typeof fetchTenderFeeds>>;
type Notice = Feeds["notices"][number];
export type ScanSettings = typeof defaults & { workspace_id?: string; open_nexus_daily_enabled?: boolean };
type CaseRecord = { id: string; source: string; external_id: string; revision_key: string | null; status: string; offer_deadline: string | null; reference: string | null; published_at: string | null; source_revision_published_at?:string|null };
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
export async function runTenderScan(input:{workspaceId:string;settings:ScanSettings; mode:"daily"|"manual"|"repair"|"regional"; regionalProvince?:BzpProvince; regionalWindow?:RegionalWindow; now?:Date; feeds?:Feeds; loadFeeds?:()=>Promise<Feeds>; reprocessExisting?:boolean; recheckRequiredFacts?:(notices:Notice[])=>Promise<{selected:number;checked:number;amountUpdated:number;planReferences:number;unavailable:number;skippedIdentity:number}>; loadPlanDiscovery?:()=>Promise<PlanDiscovery>;loadPlanForecast?:()=>Promise<PlanForecast>;localScope?:LocalSourceScope;loadLocalBips?:()=>Promise<LocalBipRun>;loadNexusHistory?:()=>Promise<NexusSnapshot|null>}) {
  const {workspaceId, mode} = input;
  const settings=capWagrowiecScope(input.settings);
  const localScope=input.localScope??(mode==="daily"||mode==="manual"?wagrowiecSourceScope([settings]):null);
  const now = input.now ?? new Date();
  const db = createServiceSupabaseClient();
  const province=input.regionalProvince;
  const window=input.regionalWindow??DEFAULT_REGIONAL_WINDOW;
  if(mode==="regional"&&(!isBzpProvince(province)||!isRegionalWindow(window)||!settings.sources.includes("bzp")))throw new Error("Wybierz obsługiwane województwo i przedział publikacji oraz włącz BZP.");
  if(mode!=="regional"&&input.regionalWindow!==undefined)throw new Error("Przedział publikacji dotyczy tylko skanu regionalnego.");
  const slot=warsawSlot(now);
  const scope=mode==="regional"&&isBzpProvince(province)?{province,window,...(()=>{const range=regionalWindowRange(window,now);return {publicationFrom:range.from.toISOString(),publicationTo:range.to.toISOString()};})()}:{};
  let runId:string;
  if(mode==="regional"&&isBzpProvince(province)){
    // One atomic claim shared by every province/window in the same workspace.
    // The RPC checks existing claim first and uses the real DB clock, rather than a client timestamp.
    const claim=await db.rpc("claim_tender_regional_scan",{p_workspace_id:workspaceId,p_province:province,p_window:window,p_day:slot.date});
    if(claim.error)throw claim.error;
    const result=claim.data as {state?:string;id?:string;run_key?:string;status?:string;summary?:object}|null;
    if(result?.state==="duplicate"&&result.run_key===regionalRunKey(province,window,slot.date))return {status:result.status??"running",deduplicated:true,summary:result.summary??{}};
    if(result?.state&&["daily_window","provider_cooldown","day_mismatch"].includes(result.state))return {status:"skipped",summary:{mode,...scope,reason:result.state}};
    if(result?.state!=="claimed"||result.run_key!==regionalRunKey(province,window,slot.date)||!result.id)throw new Error("Nie rozpoczęto regionalnego skanu.");
    runId=result.id;
  }else{
    const runKey = mode === "manual" ? `manual:${Math.floor(now.valueOf()/120000)}` : `${mode}:${slot.date}`;
    const claim = await db.from("tender_scan_runs").insert({workspace_id: workspaceId, run_key:runKey,status:"running"}).select("id").single();
    if (claim.error?.code === "23505") {
      const current=await db.from("tender_scan_runs").select("id,status,summary,created_at").eq("workspace_id",workspaceId).eq("run_key",runKey).maybeSingle();
      if (current.error) throw current.error;
      return { status: current.data?.status ?? "running", deduplicated:true, summary:current.data?.summary ?? {} };
    }
    if (claim.error || !claim.data) throw claim.error ?? new Error("Nie rozpoczęto skanu.");
    runId=claim.data.id as string;
  }
  const planDiscoveryPromise=mode==="daily"&&input.loadPlanDiscovery?input.loadPlanDiscovery().catch(()=>undefined):undefined;
  const localBipPromise=mode==="daily"&&input.loadLocalBips?input.loadLocalBips().catch(()=>undefined):undefined;
  const planForecastPromise=mode==="daily"&&input.loadPlanForecast?input.loadPlanForecast().catch(()=>undefined):undefined;
  let multiComplete=0,multiPartial=0,multiMixed=0,multiEnriched=0;
  let created=0, updated=0, valueUpdated=0, sourceLinksUpdated=0, geolocationUpdated=0, unknown=0, borderline=0, confirmedInside=0, unknownDeferred=0, outside=0, filtered=0, unmatchedUpdates=0, revisionConflicts=0, failed=0, duplicate=0;
  let sourceResults:Feeds["sources"]=[];
  const highlights:DailyHighlight[]=[];
  const unmatchedObservations:UnmatchedObservation[]=[];
  const noticePlanHints:NoticePlanHint[]=[];
  let geocoding:Feeds["geocoding"];
  let locationReview:LocationReviewSummary|undefined;
  let terminalLocationReview:Awaited<ReturnType<typeof reviewTerminalTitleLocations>>|undefined;
  let originalFactRecheck:Awaited<ReturnType<NonNullable<typeof input.recheckRequiredFacts>>>|undefined;
  const deferredSummary={queued:null as number|null,admitted:0,replayed:0,overflow:0,exhausted:0,notEligible:0,failed:0};
  const deferredEntries:DeferredEntry[]=[];
  const deferredDone:Pick<DeferredEntry,"source"|"external_id">[]=[];
  const deferredClaims=new Map<string,DeferredClaim>();
  const deferredKnown=new Map<string,DeferredKnown>();
  const bzpSnapshotConflicts=new Set<string>();
  const deferredEnabled=input.reprocessExisting!==false;
  const finishDeferred=(n:Notice,replayed=false)=>{
    if(!deferredClaims.has(deferredKey(n))||deferredDone.some(x=>deferredKey(x)===deferredKey(n)))return;
    deferredDone.push({source:n.source,external_id:n.external_id});if(replayed)deferredSummary.replayed++;
  };
  const dailyCsv=mode==="daily"&&settings.open_nexus_daily_enabled===true ? captureDailyOpenNexus(db,workspaceId,runId) : undefined;
  let status:"ok"|"partial"|"error"="error";
  try {
    const feeds=input.feeds ?? await (input.loadFeeds ? input.loadFeeds() : fetchTenderFeeds({now,...(localScope&&{localScope}),deferAddresses:true,sources:settings.sources,...(mode==="regional"&&{regionalProvince:province,regionalWindow:window}),geocodeRelevant:n=>isTenderRelevant(n,settings.keywords,settings.industries),geocodePriority:n=>localityPriority(n,[settings])}));
    sourceResults=feeds.sources;geocoding=feeds.geocoding;
    try{valueUpdated=await enrichStoredTenderValues(db,workspaceId,feeds.notices,now);}catch{failed++;}
    try{sourceLinksUpdated=await enrichStoredSourceLinks(db,workspaceId,feeds.notices);}catch{failed++;}
    const validLink=(u?:string)=>u?externalLink(u):null;
    // Only ten oldest durable discoveries may re-enter the usual admission
    // path. Fresh official data supersedes cached worksite evidence, and
    // an older original notice cannot undo a stored verified amendment.
    const all=feeds.notices.map(n=>({...n}));
    if(deferredEnabled){
      try{
        const claim=await db.rpc("claim_tender_deferred_discovery",{p_workspace_id:workspaceId,p_now:now.toISOString(),p_updates:deferredAmendments(all)});
        const result=claim.data as {claims?:DeferredClaim[];known?:DeferredKnown[]}|null;
        if(claim.error||!Array.isArray(result?.claims)||!Array.isArray(result?.known))throw claim.error??new Error("Nie odczytano kolejki.");
        for(const row of result.known.slice(0,400))deferredKnown.set(deferredKey(row),row);
        for(const n of all)if(!n.is_update){const known=deferredKnown.get(deferredKey(n));if(known?.revision_published_at){
          if(n.source==="bzp"&&deadlineInstant(n.offer_deadline)!==undefined&&deadlineInstant(n.offer_deadline)!==deadlineInstant(known.offer_deadline)){bzpSnapshotConflicts.add(deferredKey(n));continue;}
          n.offer_deadline=known.offer_deadline;n.deadline_basis_published_at=known.revision_published_at;
        }}
        for(const row of result.claims.slice(0,DEFERRED_REPLAY_LIMIT)){
          const snapshot=row.notice;
          if(!snapshot||snapshot.external_id!==row.external_id||snapshot.source!==row.source||!plausibleDeferredWorksite(snapshot,settings)||Date.parse(row.offer_deadline)<=now.valueOf())continue;
          if(!settings.sources.includes(row.source))continue;
          const key=deferredKey(row);
          deferredClaims.set(key,row);
          const fresh=all.find(n=>!n.is_update&&deferredKey(n)===key);
          if(fresh){if(row.revision_published_at&&!bzpSnapshotConflicts.has(key)){fresh.offer_deadline=row.offer_deadline;fresh.deadline_basis_published_at=row.revision_published_at;}}
          else all.push({...snapshot,offer_deadline:row.offer_deadline,deadline_basis_published_at:row.revision_published_at??undefined});
        }
      }catch{deferredSummary.failed++;}
    }
    const sorted = all.sort((a,b)=>Number(Boolean(a.is_update))-Number(Boolean(b.is_update)) ||
      Number(deferredClaims.has(deferredKey(b)))-Number(deferredClaims.has(deferredKey(a))) ||
      (Date.parse(a.published_at ?? "") || 0)-(Date.parse(b.published_at ?? "") || 0));
    // A regional historical notice is eligible only with an actual future offer
    // deadline; a newer explicitly linked update may legitimately extend it.
    const allDeadlineEvidence=regionalDeadlineEvidence(sorted);
    const trackedById=new Map<string,CaseRecord>(), trackedByRef=new Map<string,CaseRecord|null>();
    const sourceList=[...new Set(sorted.filter(n=>n.is_update).map(n=>n.source))];
    for(const source of sourceList){
      const group=sorted.filter(n=>n.is_update&&n.source===source);
      for(const field of ["external_id","reference"] as const){
        const values=[...new Set(group.map(n=>field==="external_id"?n.prior_external_id:n.reference)
          .filter((v):v is string=>Boolean(v)).map(v=>v.trim().slice(0,200)).filter(Boolean))];
        for(let i=0;i<values.length;i+=40){
          const rows=await db.from("tender_cases").select("id,source,external_id,reference,revision_key,status,offer_deadline,published_at,source_revision_published_at")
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
    const existingGeo=new Map<string,{id:string;latitude:number|null;longitude:number|null;status:string;updated_at?:string;location_review_attempts?:number;location_review_source?:string|null;location_accuracy_km?:number|null;work_location?:string|null;location_review_address?:unknown;location_review_reason?:string|null;location_review_next_at?:string|null;location_review_status?:string|null;source_revision_published_at?:string|null;worksite_set?:unknown}>();
    for(const source of [...new Set(sorted.filter(n=>!n.is_update&&(n.worksite_set||n.address_query||n.latitude!==undefined&&n.longitude!==undefined||corroboratedBzpArea(n))).map(n=>n.source))]){
      const ids=[...new Set(sorted.filter(n=>n.source===source&&!n.is_update&&(n.worksite_set||n.address_query||n.latitude!==undefined&&n.longitude!==undefined||corroboratedBzpArea(n))).map(n=>n.external_id.trim().slice(0,200)))];
      for(let i=0;i<ids.length;i+=40){const result=await db.from("tender_cases").select("id,external_id,status,updated_at,latitude,longitude,location_accuracy_km,work_location,location_review_attempts,location_review_source,location_review_address,location_review_reason,location_review_next_at,location_review_status,source_revision_published_at,worksite_set").eq("workspace_id",workspaceId).eq("source",source).in("external_id",ids.slice(i,i+40));if(result.error)throw result.error;for(const row of result.data??[])existingGeo.set(`${source}:${row.external_id}`,row);}
    }
    // Resolve address candidates after checking persisted exact points and
    // cooldowns. Shared public feeds remain unmodified between workspaces.
    // 15 locality + max 5 address calls per feed; no extra nationwide scan.
    const addressCandidates=sorted.filter(n=>{
      if(deferredClaims.has(deferredKey(n))||n.is_update||!validAddressQuery(n.address_query)||n.address_attempted||n.location_accuracy_km===0.1||!isTenderRelevant(n,settings.keywords,settings.industries)||localityPriority(n,[settings])<50)return false;
      const old=existingGeo.get(`${n.source}:${n.external_id}`);if(!old)return true;
      if(old.status!=="new"||old.location_review_source?.startsWith("ręczna ")||(old.location_accuracy_km??Infinity)<=0.1)return false;
      if(old.location_review_next_at&&Date.parse(old.location_review_next_at)>now.valueOf())return false;
      return !validAddressQuery(old.location_review_address)||addressKey(old.location_review_address)!==addressKey(n.address_query)||Boolean(old.location_review_next_at);
    });
    let addressAttempted=geocoding?.addressAttempted??0;
    if(!input.feeds&&!geocoding?.blocked&&addressCandidates.length&&addressAttempted<5){
      const available=Math.max(0,Math.min(5-addressAttempted,20-(geocoding?.attempted??0)));
      const addressStats=await enrichLocalities(addressCandidates,fetch,available,n=>localityPriority(n,[settings]),available);
      addressAttempted+=addressStats.addressAttempted;
      geocoding=geocoding?{
        lookupCandidates:geocoding.lookupCandidates+addressStats.lookupCandidates,attempted:geocoding.attempted+addressStats.attempted,
        matched:geocoding.matched+addressStats.matched,unavailable:geocoding.unavailable+addressStats.unavailable,ambiguous:geocoding.ambiguous+addressStats.ambiguous,
        unmatched:geocoding.unmatched+addressStats.unmatched,deferred:geocoding.deferred+addressStats.deferred,addressAttempted,
        addressMatched:(geocoding.addressMatched??0)+addressStats.addressMatched,addressRejected:(geocoding.addressRejected??0)+addressStats.addressRejected,blocked:Boolean(geocoding.blocked||addressStats.blocked)
      }:addressStats;
    }
    // Resolve only exact/compatible prior or unique reference in every mode.
    // Reject a reference explicitly pointing to a different tracked case.
    const linkedCase=(n:Notice):{candidate?:CaseRecord;conflict:boolean}=>{
      const ref=n.reference?.trim().slice(0,200),prior=n.prior_external_id?.trim().slice(0,200);
      const byId=prior?trackedById.get(`${n.source}:${prior}`):undefined;
      const byRef=ref?trackedByRef.get(`${n.source}:${ref}`):undefined;
      const candidate=byId??byRef??undefined;
      if(!candidate)return {conflict:false};
      if(byId&&byRef&&byId.id!==byRef.id||!regionalRevisionMatches(candidate,n))return {conflict:Boolean(byId||byRef)};
      return {candidate,conflict:false};
    };
    let conflictInstants:Set<string>|null=null;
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
          const {candidate:existing,conflict}=linkedCase(n);
          if(!existing){
            unmatchedUpdates++;if(conflict||n.deadline_evidence_invalid)revisionConflicts++;
            if(unmatchedObservations.length<UNMATCHED_UPDATE_LIMIT){
              const ref=n.reference?.trim().slice(0,200),prior=n.prior_external_id?.trim();
              const row=captureUnmatchedUpdate(n,unmatchedReason({invalidDeadline:n.deadline_evidence_invalid,conflict,ambiguous:Boolean(ref&&trackedByRef.get(`${n.source}:${ref}`)===null),hasLink:Boolean(ref||prior)}));
              if(row)unmatchedObservations.push(row);
            }
            continue;
          }
          // All original notices are processed before revisions, so this map
          // includes newly admitted cases as well as already tracked records.
          if(!conflictInstants)conflictInstants=conflictingRevisionInstants(sorted.filter(row=>row.is_update),row=>{const {candidate:target}=linkedCase(row);return target?{id:target.id,published_at:row.published_at,offer_deadline:row.offer_deadline}:null;});
          const incomingPub=deadlineInstant(n.published_at);
          if(incomingPub!==undefined&&conflictInstants.has(`${existing.id}:${incomingPub}`)){revisionConflicts++;continue;}
          const rev=n.revision_key ?? ext;
          if(!rev || rev===existing.revision_key){duplicate++;continue;}
          const pub=asDate(n.published_at);
          if(!pub){duplicate++;continue;}
          const declared=asDate(n.offer_deadline);
          // A source snapshot may already carry the last deadline. Older
          // amendments must not move it backwards just because their audit
          // marker was not captured in the selected historical window.
          const priorPub=deadlineInstant(existing.source_revision_published_at);
          if(priorPub!==undefined&&incomingPub!==undefined&&incomingPub<priorPub){duplicate++;continue;}
          if(bzpTransitionConflict(existing.offer_deadline,n)){revisionConflicts++;continue;}
          // Lock, compare, check chronological/manual evidence, update and
          // insert the history event in one DB transaction.
          const change=await db.rpc("apply_tender_source_revision",{p_workspace_id:workspaceId,p_tender_id:existing.id,
            p_expected_revision:existing.revision_key,p_expected_deadline:existing.offer_deadline,p_revision:rev,p_published_at:pub,
            p_declared_deadline:declared,p_source_url:sourceUrl,p_title:n.title.trim().slice(0,350)});
          if(change.error)throw change.error;
          const state=change.data as {state?:string;old_deadline?:string|null;new_deadline?:string|null}|null;
          if(state?.state==="duplicate"){duplicate++;continue;}
          if(state?.state==="conflict"){revisionConflicts++;continue;}
          if(state?.state!=="applied")throw new Error("Nie potwierdzono historii zmiany.");
          const previous=asDate(state.old_deadline??undefined),next=asDate(state.new_deadline??undefined);
          highlights.push({id:existing.id,kind:"change",title:n.title.trim().slice(0,350),source,sourceUrl,location:null,workLocation:null,deadline:next,previousDeadline:previous,industries:industryHints(n.title,n.cpv)});
          existing.revision_key=rev;
          existing.offer_deadline=next;
          existing.source_revision_published_at=pub;
          updated++;continue;
        }
        if(!isTenderRelevant(n,settings.keywords,settings.industries)){filtered++;finishDeferred(n);continue;}
        const due = asDate(n.offer_deadline);
        const queued=deferredClaims.get(deferredKey(n));
        const known=deferredKnown.get(deferredKey(n));
        if(known?.revision_conflict||bzpSnapshotConflicts.has(deferredKey(n))){filtered++;revisionConflicts++;continue;}
        const latest=allDeadlineEvidence.get(deferredKey(n));
        // Replayed deadlines use the most recent exact linked revision only.
        const extended=known?(latest&&(!known.revision_published_at||latest.published>Date.parse(known.revision_published_at))?latest:undefined):latest;
        const eligibleDue=extended?.due??due;
        const deadlineRevision=extended?{id:extended.revision,publishedAt:new Date(extended.published).toISOString()}:known?.revision_published_at&&known.revision_id?{id:known.revision_id,publishedAt:known.revision_published_at}:null;
        if(extended?.ambiguous){filtered++;revisionConflicts++;if(queued)deferredSummary.failed++;continue;}
        if((mode==="regional"&&!eligibleDue)||(eligibleDue&&Date.parse(eligibleDue)<=now.valueOf())){filtered++;finishDeferred(n);continue;}
        const latitude=typeof n.latitude==="number"&&Number.isFinite(n.latitude)&&Math.abs(n.latitude)<=90?n.latitude:null;
        const longitude=typeof n.longitude==="number"&&Number.isFinite(n.longitude)&&Math.abs(n.longitude)<=180?n.longitude:null;
        const complete = latitude!==null && longitude!==null;
        const range = complete?distanceKm(settings.center_lat,settings.center_lon,latitude,longitude):null;
        const accuracy = complete && typeof n.location_accuracy_km==="number" &&
          Number.isFinite(n.location_accuracy_km) && n.location_accuracy_km>=0 ? n.location_accuracy_km : null;
        const siteSet=worksiteRanges(n.worksite_set,settings),siteRange=siteSet.worksite_range;
        const hasMulti=Boolean(siteSet.worksite_set);
        const pointLocal=siteSet.worksite_point_ranges.some(p=>p.range==="inside"||p.range==="borderline");
        const locationState=hasMulti?siteRange==="all_inside"?"inside":siteRange==="all_outside"?"outside":siteRange==="borderline"?"borderline":"unknown":tenderScanDistance(range,settings.radius_km,accuracy);
        const acceptedDistance=locationState==="inside"?range:null;
        const plan=n.source==="bzp"&&/^\d{4}\/BZP \d{8}\/01$/.test(ext)?readNoticePlanReference(n.official_plan_reference):null;
        const planLocation=siteRange==="mixed"?"mixed":locationState;
        if(plan&&(planLocation==="inside"||planLocation==="borderline"||planLocation==="mixed")){
          const hint=readNoticePlanHint({...plan,noticeNumber:ext,noticeUrl:sourceUrl,title:n.title.trim().slice(0,350),publisher:n.buyer?.trim().slice(0,250),location:planLocation,publishedAt:asDate(n.published_at),workLocation:n.work_location?.trim().slice(0,250)||null});
          if(hint)noticePlanHints.push(hint);
        }
        const old=existingGeo.get(`${source}:${ext}`);
        if(old){
          finishDeferred(n);
          const manual=old.location_review_source?.startsWith("ręczna ");
          const previousPoint=old.latitude!==null&&old.longitude!==null;
          const upgraded=previousPoint&&(old.location_accuracy_km??0)>0.1&&accuracy===0.1;
          const sameAddress=validAddressQuery(old.location_review_address)&&validAddressQuery(n.address_query)&&addressKey(old.location_review_address)===addressKey(n.address_query);
          const dueReview=!old.location_review_next_at||Date.parse(old.location_review_next_at)<=now.valueOf();
          if(old.status==="new"&&old.updated_at&&!manual&&hasMulti&&worksiteSetImproves(old.worksite_set,n.worksite_set)&&(!previousPoint||((old.location_accuracy_km??0)>0.1&&Boolean(siteSet.worksite_set?.points.length)&&(siteSet.worksite_set?.completeness==="complete"||n.location_review_source==="opisy poszczególnych części BZP"||n.location_review_source==="miejsce wskazane w ogłoszeniu")))){
            // Replace an earlier approximate single point only when the
            // original official notice independently enumerates multiple
            // actual sites. Never touch a manual/precise point or case stage.
            const multiEvidence={...n,latitude:undefined,longitude:undefined,location_accuracy_km:undefined,address_query:undefined};
            const update=db.from("tender_cases").update({work_location:n.work_location?.trim().slice(0,250)||null,latitude:null,longitude:null,location_accuracy_km:null,distance_km:null,...reviewPatch(multiEvidence,now,old.location_review_attempts??0)}).eq("workspace_id",workspaceId).eq("id",old.id).eq("status","new").eq("updated_at",old.updated_at);
            const change=await (previousPoint?update.eq("latitude",old.latitude).eq("longitude",old.longitude):update.is("latitude",null).is("longitude",null)).select("id").maybeSingle();
            if(change.error)throw change.error;
            if(change.data){multiEnriched++;await event(db,workspaceId,old.id,"location_enriched",{source_url:sourceUrl,origin:"multiple_worksites",worksite_range:siteRange,worksite_set:siteSet.worksite_set});}
            duplicate++;continue;
          }
          // Do not degrade a previously verified set to one apparent locality
          // when a later incomplete source repeats only a portion of the scope.
          if(parseWorksiteSet(old.worksite_set)){duplicate++;continue;}
          if(old.status==="new"&&old.updated_at&&!manual&&!previousPoint&&!hasMulti&&!old.source_revision_published_at&&!n.deadline_basis_published_at&&old.location_review_status&&["ambiguous","missing","pending","provider_error"].includes(old.location_review_status)&&corroboratedBzpArea(n)){
            // A newly corroborated city/commune is useful even without an
            // address. Update only the unresolved unamended exact case, never
            // replace coordinates, an existing area/set or a user's decision.
            const change=await db.from("tender_cases").update({work_location:n.work_location!.slice(0,250),latitude:null,longitude:null,location_accuracy_km:null,distance_km:null,...reviewPatch(n,now,old.location_review_attempts??0)}).eq("workspace_id",workspaceId).eq("id",old.id).eq("status","new").eq("updated_at",old.updated_at).eq("location_review_status",old.location_review_status).is("latitude",null).is("longitude",null).is("worksite_set",null).is("source_revision_published_at",null).select("id").maybeSingle();
            if(change.error)throw change.error;
            if(change.data){await event(db,workspaceId,old.id,"location_enriched",{source_url:sourceUrl,origin:"corroborated_official_area",work_location:n.work_location,location_state:"unknown",location_verified:false});geolocationUpdated++;}
            duplicate++;continue;
          }
          if(old.status==="new"&&old.updated_at&&!manual&&complete&&accuracy!==null&&(!previousPoint||upgraded)){
            const update=db.from("tender_cases").update({work_location:n.work_location?.trim().slice(0,250)||null,latitude,longitude,location_accuracy_km:accuracy,distance_km:acceptedDistance,...reviewPatch(n,now,old.location_review_attempts??0)}).eq("workspace_id",workspaceId).eq("id",old.id).eq("status","new").eq("updated_at",old.updated_at);
            const change=await (previousPoint?update.eq("latitude",old.latitude).eq("longitude",old.longitude):update.is("latitude",null).is("longitude",null)).select("id").maybeSingle();
            if(change.error)throw change.error;
            if(change.data){await event(db,workspaceId,old.id,"location_enriched",{source_url:sourceUrl,location_state:locationState,location_accuracy_km:accuracy,location_registry:n.location_registry??null,...(upgraded&&{origin:"precise_address_upgrade"})});geolocationUpdated++;}
          }else if(old.status==="new"&&old.updated_at&&!manual&&validAddressQuery(n.address_query)&&dueReview&&(!sameAddress||n.address_attempted)&&(!previousPoint||(old.location_accuracy_km??0)>0.1)&&n.address_resolution!=="not_needed"){
            // Persist only official public evidence for bounded later retries.
            const evidence=previousPoint?{...n,latitude:old.latitude!,longitude:old.longitude!,location_accuracy_km:old.location_accuracy_km!,work_location:old.work_location??n.work_location,location_review_source:old.location_review_source??n.location_review_source,location_review_reason:n.address_attempted?n.location_review_reason:old.location_review_reason??n.location_review_reason,location_review_status:"located" as const}:n;
            const update=db.from("tender_cases").update(reviewPatch(evidence,now,old.location_review_attempts??0)).eq("workspace_id",workspaceId).eq("id",old.id).eq("status","new").eq("updated_at",old.updated_at);
            const change=await (previousPoint?update.eq("latitude",old.latitude).eq("longitude",old.longitude):update.is("latitude",null).is("longitude",null)).select("id").maybeSingle();if(change.error)throw change.error;
          }
          duplicate++;continue;
        }
        if(locationState==="outside"){outside++;finishDeferred(n);continue;}
        // Do not turn a nationwide unresolved notice into a local opportunity.
        // Only a candidate with a plausible locality hint can join review.
        // The dashboard separates these from verified in-radius results.
        if(queued&&locationState==="unknown"&&!plausibleDeferredWorksite(n,settings)){unknownDeferred++;deferredSummary.notEligible++;finishDeferred(n);continue;}
        if(locationState==="unknown"&&!pointLocal&&(Boolean(localScope)&&!plausibleMunicipalWorksite(n,settings)||!plausibleDeferredWorksite(n,settings)||unknown>=25)){
          unknownDeferred++;
          // Fresh unknowns with actual nearby evidence are retained even when
          // this run's cap is full. Nationwide uncertainty is not queued.
          if(deferredEnabled){
            const revision=latest&&!latest.ambiguous&&(!known?.revision_published_at||latest.published>Date.parse(known.revision_published_at))?latest:undefined;
            const candidate=deferredSnapshot(n,revision?.due??eligibleDue,now,settings,revision);
            if(candidate&&deferredEntries.length<DEFERRED_ADMISSION_LIMIT){deferredEntries.push(candidate);}
            else if(candidate){deferredSummary.overflow++;}else deferredSummary.notEligible++;
          }
          continue;
        }
        const ref=n.reference?.trim().slice(0,200) || null;
        if(ref&&n.buyer){
          const cross=await db.from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("reference",ref)
            .eq("buyer",n.buyer.trim().slice(0,250)).limit(1);
          if(cross.error) throw cross.error;
          if(cross.data?.length){duplicate++;finishDeferred(n);continue;}
        }
        const officialValue=noticeValuePatch(n,now);
        const buyerIdentity=!queued&&!deadlineRevision&&!extended&&!n.is_update&&(source==="bzp"||source==="ted")?readBuyerIdentity(n.official_buyer_identity):null;
        const originalAnchor=!queued&&!deadlineRevision&&!extended&&!n.is_update&&(source==="bzp"||source==="ted")&&asDate(n.published_at);
        const formal=n.source==="bzp"&&/^\d{4}\/BZP \d{8}\/01$/.test(ext)&&!extended&&!known?.revision_published_at?readNoticeFormalEvidence(n.official_formal_evidence):null;
        const insert=await db.from("tender_cases").insert({...(officialValue??{}),workspace_id:workspaceId,title:n.title.trim().slice(0,350),
          reference:ref,buyer:n.buyer?.trim().slice(0,250)||null,source,source_url:sourceUrl,procedure_url:validLink(officialBzpPlatformLink(n)??n.procedure_url),
          external_id:ext,revision_key:n.revision_key??null,...(!queued&&!deadlineRevision&&!extended&&normalizeOriginalCpv(n.cpv)&&{original_cpv_codes:normalizeOriginalCpv(n.cpv)}),work_location:n.work_location?.trim().slice(0,250)||null,
          latitude:!hasMulti&&complete?latitude:null,longitude:!hasMulti&&complete?longitude:null,location_accuracy_km:hasMulti?null:accuracy,distance_km:hasMulti?null:acceptedDistance,offer_deadline:eligibleDue,published_at:asDate(n.published_at),...(deadlineRevision&&{source_revision_published_at:deadlineRevision.publishedAt}),
          status:"new",...reviewPatch(hasMulti?{...n,latitude:undefined,longitude:undefined,location_accuracy_km:undefined,address_query:undefined}:n,now)}).select("id,source,external_id,reference,revision_key,status,offer_deadline,published_at,source_revision_published_at").single<CaseRecord>();
        if(insert.error?.code==="23505"){duplicate++;finishDeferred(n);continue;}
        if(insert.error||!insert.data)throw insert.error??new Error("Nie udało się dodać ogłoszenia.");
        await event(db,workspaceId,insert.data.id,"source_added",{source_url:sourceUrl,location_verified:locationState==="inside",
          ...(originalAnchor&&{notice_external_id:ext,notice_published_at:asDate(n.published_at),notice_buyer_name:n.buyer?.trim().slice(0,250)||null,notice_title:n.title.trim().slice(0,350)}),...(buyerIdentity&&sameBuyerName(buyerIdentity.name,n.buyer)&&{original_buyer_identity:buyerIdentity}),
          location_state:locationState,location_accuracy_km:hasMulti?null:accuracy,location_registry:n.location_registry??null,...(queued&&{discovery_queue:"deferred",queue_attempts:queued.attempts}),...(hasMulti&&{worksite_range:siteRange,worksite_set:siteSet.worksite_set}),...(officialValue&&{verified_value:officialValue}),...(formal&&{original_formal_evidence:formal,notice_published_at:asDate(n.published_at),notice_external_id:ext}),...(plan&&{original_plan_reference:plan,notice_external_id:ext}),...(mode==="regional"&&!queued&&{discovery:"regional",...scope,original_offer_deadline:n.historical_offer_deadline??due,eligible_offer_deadline:eligibleDue,...(source==="bzp"&&{api_offer_deadline:due})}),...(deadlineRevision&&{deadline_evidence_revision:deadlineRevision.id,deadline_evidence_published_at:deadlineRevision.publishedAt}),...(queued&&{discovery:"deferred_review",eligible_offer_deadline:eligibleDue,...(deadlineRevision&&{deadline_evidence_revision:deadlineRevision.id,deadline_evidence_published_at:deadlineRevision.publishedAt})})});
        if(deadlineRevision)insert.data.source_revision_published_at=deadlineRevision.publishedAt;
        trackedById.set(`${source}:${ext}`,insert.data);
        if(ref){const key=`${source}:${ref}`;trackedByRef.set(key,trackedByRef.has(key)?null:insert.data);}
        highlights.push({id:insert.data.id,kind:"new",title:n.title.trim().slice(0,350),source,sourceUrl,location:siteRange==="mixed"?"mixed":locationState,workLocation:n.work_location?.trim().slice(0,250)||null,deadline:eligibleDue,industries:industryHints(n.title,n.cpv),...(formal&&{formal}),...(plan&&{plan})});
        created++;finishDeferred(n,true); if(hasMulti){if(siteSet.worksite_set?.completeness==="complete")multiComplete++;else multiPartial++;if(siteRange==="mixed")multiMixed++;} if(locationState==="unknown"&&siteRange!=="mixed")unknown++; if(locationState==="borderline")borderline++; if(locationState==="inside")confirmedInside++;
      }catch{ failed++; }
    }
    if(deferredEnabled){
      try{
        const saved=await db.rpc("store_tender_deferred_discovery",{p_workspace_id:workspaceId,p_now:now.toISOString(),p_entries:deferredEntries,p_done:deferredDone});
        if(saved.error||!saved.data)throw saved.error??new Error("Nie zapisano kolejki.");
        const result=saved.data as {queued:number;admitted:number;overflow:number;exhausted:number};
        deferredSummary.queued=result.queued;deferredSummary.admitted=result.admitted;deferredSummary.overflow+=result.overflow;deferredSummary.exhausted=result.exhausted;
      }catch{deferredSummary.failed++;}
    }
    // Resolve older, previously unlocated records from this same workspace;
    // new record review fields prevent immediately repeating the feed's lookup.
    if(input.reprocessExisting!==false){
      try{locationReview=await reviewPendingLocations({db,workspaceId,settings,now,notices:sorted,maxLookups:geocoding?.blocked?0:6,maxAddressLookups:geocoding?.blocked?0:Math.max(0,5-addressAttempted)});geolocationUpdated+=locationReview.located;}
      catch{locationReview={...EMPTY_LOCATION_REVIEW,failed:1};}
    }
    if(mode==="daily"&&input.reprocessExisting!==false){
      try{terminalLocationReview=await reviewTerminalTitleLocations({db,workspaceId,settings,now});geolocationUpdated+=terminalLocationReview.located;failed+=terminalLocationReview.failed;}catch{failed++;}
    }
    if(mode==="daily"&&input.recheckRequiredFacts&&sourceResults.some(s=>s.source==="bzp"&&s.status==="ok")){
      try{originalFactRecheck=await input.recheckRequiredFacts(feeds.notices);valueUpdated+=originalFactRecheck.amountUpdated;if(originalFactRecheck.unavailable||originalFactRecheck.skippedIdentity)failed++;}catch{failed++;}
    }
    const successfulSources=sourceResults.filter(s=>s.status==="ok"||s.status==="partial").length;
    status=successfulSources===0?"error":failed||revisionConflicts||deferredSummary.failed||deferredSummary.overflow||locationReview?.failed||sourceResults.some(s=>s.status!=="ok")?"partial":"ok";
  }catch{status="error";}
 const openNexusDaily=dailyCsv?await dailyCsv:undefined;
  if(status==="ok"&&openNexusDaily&&(openNexusDaily.state!=="finished"&&openNexusDaily.state!=="duplicate"||!("status" in openNexusDaily)||openNexusDaily.status!=="ok"))status="partial";
  const sourceHistoryNexus=mode==="daily"&&input.loadNexusHistory?await input.loadNexusHistory().catch(()=>null):null;
  const planDiscovery=await planDiscoveryPromise;
  const planForecast=await planForecastPromise;
  const localBipIndexes=await localBipPromise;
  if(status==="ok"&&(input.loadLocalBips&&(!localBipIndexes||localBipIndexes.deferred>0||localBipIndexes.results.some(r=>r.status!=="checked"||r.limited))||input.loadPlanForecast&&(!planForecast||planForecast.deferred>0||planForecast.unavailable.length>0||planForecast.plans.some(p=>p.warnings.length>0))))status="partial";
  const summary={...(sourceHistoryNexus&&{sourceHistoryNexus}),scanProfile:{area:settings.area_label,radius:settings.radius_km,sources:settings.sources,...(localScope&&{localScope})},highlights:rankDailyHighlights(highlights),noticePlanHints:collectNoticePlanHints(noticePlanHints),...(openNexusDaily&&{openNexusDaily}),...(planDiscovery&&{planDiscovery}),...(planForecast&&{planForecast}),...(localBipIndexes&&{localBipIndexes}),created,updated,valueUpdated,sourceLinksUpdated,geolocationUpdated,multiComplete,multiPartial,multiMixed,multiEnriched,confirmedInside,unknown,borderline,unknownDeferred,outside,filtered,unmatchedUpdates,unmatchedUpdateLedger:unmatchedLedger(unmatchedUpdates,unmatchedObservations),revisionConflicts,failed,duplicate,sources:sourceResults,geocoding,...(deferredEnabled&&{deferredReview:deferredSummary}),...(locationReview&&{locationReview}),...(terminalLocationReview&&{terminalLocationReview}),...(originalFactRecheck&&{originalFactRecheck}),mode,...scope,day:slot.date};
  const done=await db.from("tender_scan_runs").update({status,summary,finished_at:new Date().toISOString()})
    .eq("workspace_id",workspaceId).eq("id",runId);
  if(done.error)throw done.error;
  return {status,summary};
}
export function emptyScanSettings(workspaceId: string) {return {...defaults,workspace_id:workspaceId};}
