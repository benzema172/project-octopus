import {readNoticePlanReference,officialNoticePlanUrl,officialNoticeUrl} from './notice-plan-references';
import {officialPlanUrl} from './planned-value';
import {positivePln} from './value';
import {distanceKm,tenderScanDistance} from './policy';
import type {PlanDiscoveryCandidate} from './plan-discovery';
import type {PlanForecast,ForecastPlan} from './plan-forecast';
export const REQUIRED_PLAN_PRIORITY_LIMIT=4;
export type PlanFactCase={id:string;title:string;buyer?:string|null;source?:string|null;external_id?:string|null;source_url?:string|null;published_at?:string|null;offer_deadline?:string|null;value_pln?:unknown;planned_value_pln?:unknown;location_review_status?:string|null;location_review_source?:string|null;latitude?:number|null;longitude?:number|null;location_accuracy_km?:number|null;worksite_set?:unknown};
export type PlanFactOrigin={tender_id:string;detail:unknown;kind?:string};
export type PlanFactHint={caseId:string;notice:string;ref:string;position:string;publisher:string;title:string;noticeUrl:string;publishedAt:string;deadline:string};
export type PlanFactCandidate={amount:number;source:string;ref:string;position:string;page:number;title:string;publisher:string;sha256:string;observedAt:string};
const obj=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const norm=(x:unknown)=>typeof x==='string'?x.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pl-PL'):'';
const sha=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const civil=(x:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(x));
export function requiredPlanHint(t:PlanFactCase,origins:readonly PlanFactOrigin[]):PlanFactHint|null{
 if(t.source!=='bzp'||t.value_pln!=null||t.planned_value_pln!=null||t.worksite_set!=null||['area','multi_site'].includes(t.location_review_status??'')||!norm(t.title)||!norm(t.buyer)||!date(t.published_at)||!date(t.offer_deadline))return null;
 const rows=origins.filter(e=>e.tender_id===t.id),originals=rows.filter(e=>!e.kind||e.kind==='source_added');if(originals.length!==1)return null;
 const base=obj(originals[0].detail),recovered=rows.filter(e=>e.kind==='required_fact_source_checked'&&obj(e.detail).state==='matched'&&sha(obj(e.detail).source_sha256));
 // Append-only recheck can repair a missing reference, never replace an
 // original reference or pick from conflicting matches.
 if(recovered.length>1)return null;
 const oldPlan=readNoticePlanReference(base.original_plan_reference),recovery=obj(recovered[0]?.detail),recoveredPlan=readNoticePlanReference(recovery.original_plan_reference);
 if(oldPlan&&recoveredPlan&&(oldPlan.ref!==recoveredPlan.ref||JSON.stringify(oldPlan.positions)!==JSON.stringify(recoveredPlan.positions)||oldPlan.positionsIncomplete!==recoveredPlan.positionsIncomplete||oldPlan.positionTitle&&recoveredPlan.positionTitle&&norm(oldPlan.positionTitle)!==norm(recoveredPlan.positionTitle)))return null;
 const useRecovery=!oldPlan||!oldPlan.positionTitle&&Boolean(recoveredPlan?.positionTitle);
 const d=useRecovery?recovery:base,plan=useRecovery?recoveredPlan:oldPlan,notice=t.external_id;
 if(!plan||plan.positionsIncomplete||plan.positions.length!==1||typeof notice!=='string'||d.notice_external_id!==notice)return null;
 const source=officialNoticeUrl(d.source_url,notice),current=officialNoticeUrl(t.source_url,notice);
 if(!source||source!==current||d.notice_title!=null&&norm(d.notice_title)!==norm(t.title)||d.notice_buyer_name!=null&&norm(d.notice_buyer_name)!==norm(t.buyer)||d.notice_published_at!=null&&(!date(d.notice_published_at)||Date.parse(d.notice_published_at)!==Date.parse(t.published_at)))return null;
 return {caseId:t.id,notice,ref:plan.ref,position:plan.positions[0],publisher:t.buyer!,title:plan.positionTitle??t.title,noticeUrl:source,publishedAt:t.published_at,deadline:t.offer_deadline};
}
export function prioritizedPlanTargets(input:readonly{case:PlanFactCase;origins:readonly PlanFactOrigin[];center:{center_lat:number;center_lon:number;radius_km:number}}[],now:Date):PlanDiscoveryCandidate[]{
 const targets:PlanFactHint[]=[];
 for(const row of input){const t=row.case,c=row.center;
  if(t.location_review_status!=='located'||!norm(t.location_review_source)||typeof t.latitude!=='number'||typeof t.longitude!=='number'||typeof t.location_accuracy_km!=='number'||!Number.isFinite(t.location_accuracy_km)||t.location_accuracy_km<0||!Number.isFinite(t.latitude)||!Number.isFinite(t.longitude)||!Number.isFinite(c.center_lat)||!Number.isFinite(c.center_lon)||!Number.isFinite(c.radius_km)||c.radius_km<=0||tenderScanDistance(distanceKm(c.center_lat,c.center_lon,t.latitude,t.longitude),Math.min(60,c.radius_km),t.location_accuracy_km)!=='inside')continue;
  const h=requiredPlanHint(t,row.origins);if(h&&Date.parse(h.deadline)>now.valueOf())targets.push(h);
 }
 const refs=new Map<string,PlanFactHint>(),conflicts=new Set<string>();
 for(const h of targets.sort((a,b)=>Date.parse(a.deadline)-Date.parse(b.deadline)||a.notice.localeCompare(b.notice))){const old=refs.get(h.ref);if(old&&norm(old.publisher)!==norm(h.publisher))conflicts.add(h.ref);else if(!old)refs.set(h.ref,h);}
 return [...refs.values()].filter(h=>!conflicts.has(h.ref)).slice(0,REQUIRED_PLAN_PRIORITY_LIMIT).flatMap(h=>{const attachment=officialNoticePlanUrl(h.ref),match=/^(\d{4}\/BZP \d{8})\/(\d{2})\/P$/.exec(h.ref);return attachment&&match?[{ref:h.ref,family:match[1],version:Number(match[2]),sourceId:'official-notice-plan',publisher:h.publisher,evidence:h.noticeUrl,attachment}]:[]});
}
/** An exact plan row can be displayed as provisional net evidence, never
 * promoted to official estimate or silently written as user-confirmed. */
export function matchRequiredPlan(h:PlanFactHint,snapshots:readonly PlanForecast[]):PlanFactCandidate|null{
 const family=h.ref.slice(0,-5),version=Number(h.ref.slice(-4,-2));
 const matches:Array<{plan:ForecastPlan;observedAt:string}>=[];
 for(const snap of snapshots.slice(0,10)){
  if(!snap||snap.initial===true||!date(snap.checkedAt)||!Array.isArray(snap.plans))continue;
  for(const plan of snap.plans.slice(0,24)){
   if(!plan||typeof plan.ref!=='string')continue;
   if(plan.ref.startsWith(family+'/')&&/\/\d{2}\/P$/.test(plan.ref)&&Number(plan.ref.slice(-4,-2))>version)return null;
   if(plan.ref===h.ref)matches.push({plan,observedAt:snap.checkedAt});
  }
 }
 if(!matches.length)return null;
 const candidates:PlanFactCandidate[]=[];
 for(const {plan,observedAt} of matches){
  // Row-specific warnings on other positions do not invalidate this exact
  // source row. Global page/layout/limit and target-row warnings still fail
  // closed; this stays provisional evidence, not proof of a complete plan.
  if(!sha(plan.sha256)||!Array.isArray(plan.warnings)||plan.warnings.some(w=>{const scoped=typeof w==='string'&&/^Strona [1-9]\d{0,3}, poz\. ([12]\.[123]\.[1-9]\d{0,3}): niejednoznaczny lub niepełny wiersz; sprawdź ręcznie\.$/.exec(w);return !scoped||scoped[1]===h.position;})||norm(plan.publisher)!==norm(h.publisher)||!/^\d{4}-\d{2}-\d{2}$/.test(plan.publicationDate)||!date(plan.publicationDate)||plan.publicationDate>civil(h.publishedAt)||!Array.isArray(plan.records))return null;
  const rows=plan.records.filter(r=>r.position===h.position&&r.ref===h.ref);if(rows.length!==1)return null;
  const row=rows[0],amount=positivePln(row.amountNet),source=officialPlanUrl(row.source,h.ref);
  if(amount===null||!source||row.change==='withdrawn'||norm(row.title)!==norm(h.title)||!Number.isSafeInteger(row.page)||row.page<1||!source.endsWith('#page='+row.page))return null;
  candidates.push({amount,source,ref:h.ref,position:h.position,page:row.page,title:row.title,publisher:plan.publisher,sha256:plan.sha256,observedAt});
 }
 const first=candidates[0];return candidates.every(c=>c.amount===first.amount&&c.source===first.source&&c.sha256===first.sha256)?first:null;
}
