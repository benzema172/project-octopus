import {organizationCandidates,organizationCandidateKey,organizationRegistry,type OrganizationCase,type OrganizationObservation} from "./organization-register";
import {MARKET_HISTORY_LIMIT,observationPublication} from "./market-chronology";
import {money} from "./market-comparison";
import {distanceKm,tenderScanDistance,externalLink} from "./policy";
import {worksiteRanges} from "./worksite-set";
import {readNoticeFormalEvidence} from "./notice-formal";
import {verifiedProfileCodes} from "./cpv-profile-rules";
import {industryHints} from "./daily-brief";

export const COMPETITOR_CASE_LIMIT=24;
type Registry=ReturnType<typeof organizationRegistry>;
type Group=Registry["groups"][number];
type Case=OrganizationCase&{title:string;work_location?:unknown;location_review_status?:unknown;location_review_source?:unknown;latitude?:unknown;longitude?:unknown;location_accuracy_km?:unknown;worksite_set?:unknown;source?:unknown;external_id?:unknown;source_revision_published_at?:unknown;original_cpv_codes?:unknown;offer_deadline?:unknown};
export type CompetitorInput={case:Case;opening:OrganizationObservation[];awards:OrganizationObservation[];originals:OrganizationObservation[]};
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const time=(x:unknown)=>typeof x==="string"&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const valid=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const center={center_lat:52.808,center_lon:17.199,radius_km:60};
function area(c:Case){
 if(c.worksite_set!=null){const r=worksiteRanges(c.worksite_set,center);return {range:r.worksite_range,places:r.worksite_point_ranges.map(p=>({label:p.label,distance:p.distance_km})),basis:"Zapisane miejsca robót"};}
 if(c.location_review_status!=="located"||typeof c.location_review_source!=="string"||!/(GUGiK|ręczna weryfikacja użytkownika)/u.test(c.location_review_source)||typeof c.work_location!=="string"||!c.work_location.trim()||!valid(c.latitude,49,55)||!valid(c.longitude,14,25)||!valid(c.location_accuracy_km,0,50))return {range:"unknown",places:[],basis:null};
 const distance=distanceKm(center.center_lat,center.center_lon,c.latitude,c.longitude);
 return {range:tenderScanDistance(distance,60,c.location_accuracy_km),places:[{label:c.work_location,distance}],basis:c.location_review_source};
}
function newest(rows:OrganizationObservation[]){
 if(!rows.length||rows.length>MARKET_HISTORY_LIMIT||rows.some(r=>!observationPublication(r.detail)))return null;
 const n=Math.max(...rows.map(r=>Date.parse(observationPublication(r.detail)!))),same=rows.filter(r=>Date.parse(observationPublication(r.detail)!)===n);
 return same.length===1?same[0]:null;
}
function wholeCase(input:CompetitorInput){
 const c=input.case;
 if(c.source!=="bzp"||c.source_revision_published_at!=null||input.originals.length!==1||typeof c.external_id!=="string"||!/^\d{4}\/BZP \d{8}\/01$/.test(c.external_id))return false;
 const d=obj(input.originals[0].detail);
 return d.notice_external_id===c.external_id&&typeof d.source_url==="string"&&d.source_url===c.source_url&&time(d.notice_published_at)!==null&&time(d.notice_published_at)===time(c.published_at)&&readNoticeFormalEvidence(d.original_formal_evidence)?.lots==="no";
}
function distinct(a:Group,b:Group){
 // Different local units or disjoint identifier types alone do not prove distinct legal suppliers.
 if(a.key===b.key||a.conflict||b.conflict||a.regon?.length===14||b.regon?.length===14)return false;
 return !!(a.nip&&b.nip?a.nip!==b.nip:a.regon&&b.regon&&a.regon.length===9&&b.regon.length===9&&a.regon!==b.regon);
}
const price=(v:unknown)=>{const n=money(v);return n!==null&&n>0?n/100:null;};
export function competitorCaseIds(g:Group){return [...new Set(g.members.filter(m=>m.link.candidate.role!=="buyer").map(m=>m.caseId))];}
export function competitorProfile(registry:Registry,key:string,inputs:CompetitorInput[],asOf:string){
 const group=registry.groups.find(g=>g.key===key);if(!group||group.conflict)return null;
 const ids=competitorCaseIds(group),selected=ids.slice(0,COMPETITOR_CASE_LIMIT),rows=selected.flatMap(id=>{
  const matches=inputs.filter(x=>x.case.id===id);if(matches.length!==1)return [];
  const input=matches[0],c=input.case,geo=area(c),current=organizationCandidates(c,input.opening,input.awards),opened=newest(input.opening),awarded=newest(input.awards);
  const od=obj(opened?.detail),ad=obj(awarded?.detail),deadline=time(c.offer_deadline),now=time(asOf);
  const validTime=(e:OrganizationObservation|null)=>{const t=e?time(observationPublication(e.detail)):null;return deadline!==null&&now!==null&&t!==null&&t>=deadline&&t<=now;};
  const source=(e:OrganizationObservation|null)=>{
   const d=obj(e?.detail);if(!e||!validTime(e)||typeof d.sourceUrl!=="string"||d.sourceUrl.length>1000)return null;
   const safe=externalLink(d.sourceUrl);if(!safe)return null;
   const u=new URL(safe);if(!u.hostname.includes(".")||u.port||/^(?:localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname)||[...u.searchParams.keys()].some(k=>/token|secret|password|signature|session|auth|key/i.test(k)))return null;
   return {eventId:e.id,url:safe,publishedAt:observationPublication(d)!};
  };
  const os=source(opened),as=source(awarded);
  const linked=(g:Group,role:"opening"|"award")=>current.candidates.filter(x=>x.role===role&&g.members.some(m=>m.caseId===id&&organizationCandidateKey(m.link.candidate)===organizationCandidateKey(x)));
  const ownOpen=linked(group,"opening"),ownAward=linked(group,"award");
  const offers=Array.isArray(od.offers)?od.offers.map(obj):[];
  const ownPrice=os&&ownOpen.length===1?price(offers.find(o=>o.bidder===ownOpen[0].name)?.gross):null;
  const awardPrice=as?price(ad.gross):null;
  const other=registry.groups.filter(g=>distinct(group,g)&&linked(g,"award").length===1);
  const winningOpening=other.length===1?linked(other[0],"opening"):[];
  const winnerPrice=winningOpening.length===1?price(offers.find(o=>o.bidder===winningOpening[0].name)?.gross):null;
  let outcome:"win"|"loss"|"cancelled"|"unresolved"|"scope_unknown"|"historical"="unresolved";
  const chronological=!!as&&(!input.opening.length||!!os&&time(as.publishedAt)!>=time(os.publishedAt)!);
  if(!ownOpen.length&&!ownAward.length)outcome="historical";
  else if(as&&chronological&&ad.outcome==="cancelled"&&ownPrice!==null)outcome="cancelled";
  else if(!registry.partial&&as&&chronological&&ad.outcome==="selected"&&ownAward.length===1&&awardPrice!==null)outcome="win";
  else if(!registry.partial&&as&&chronological&&ad.outcome==="selected"&&ownPrice!==null&&other.length===1&&awardPrice!==null){
   // A historic single-case flag is not sufficient after any source revision.
   // Require the winner's separately verified opening identity, same price,
   // one exact original and no partial offers; otherwise leave unresolved.
   outcome=wholeCase(input)&&winnerPrice===awardPrice&&!!os&&current.issues.length===0?"loss":"scope_unknown";
  }
  const codes=verifiedProfileCodes(c.original_cpv_codes,c.source,c.source_revision_published_at);
  return [{caseId:id,title:c.title,geo,outcome,opening:ownPrice!==null&&os?{...os,gross:ownPrice}:null,award:as&&ad.outcome==="selected"&&awardPrice!==null?{...as,gross:awardPrice,own:ownAward.length===1}:null,cancellation:outcome==="cancelled"?as:null,cpv:codes,industry:industryHints("",codes),issues:current.issues,wholeCase:wholeCase(input)}];
 });
 const local=rows.filter(r=>r.geo.range==="inside"||r.geo.range==="all_inside");
 return {key,asOf,partial:registry.partial||ids.length>COMPETITOR_CASE_LIMIT||rows.length!==selected.length,linkedCases:ids.length,checked:rows.length,localCount:local.length,wins:local.filter(r=>r.outcome==="win").length,losses:local.filter(r=>r.outcome==="loss").length,cancelled:local.filter(r=>r.outcome==="cancelled").length,unresolved:local.filter(r=>!["win","loss","cancelled"].includes(r.outcome)).length,rows};
}
