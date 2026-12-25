import {externalLink,warsawSlot} from "./policy";
import {money} from "./market-comparison";
export const RESULT_WATCH_STATUSES=["observed","formal","detailed","priced","submitted"] as const;
export const RESULT_WATCH_KINDS=["market_opening_logged","market_award_logged","result_watch_checked"] as const;
export const RESULT_WATCH_CASE_LIMIT=100,RESULT_WATCH_EVENT_LIMIT=500;
export type ResultWatchCase={id:string;title:string;reference:string|null;status:string;offer_deadline:string;source_url:string|null;procedure_url:string|null;source_revision_published_at:string|null};
export type ResultWatchEvent={id:string;tender_id:string;kind:string;detail:unknown;created_at:string};
type WatchStatus="awaiting_opening"|"awaiting_award"|"selected"|"cancelled"|"review"|"history_incomplete";
type Evidence={publishedAt:string;sourceUrl:string;outcome:"opening"|"selected"|"cancelled";signature:string};
type Check={at:string;outcome:"not_found"|"unavailable";sourceUrl:string};
const obj=(x:unknown)=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const date=(x:unknown):string|null=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u.test(x)&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
const link=(x:unknown)=>typeof x==="string"?externalLink(x):null;
export function caseWatchSource(c:ResultWatchCase){return link(c.procedure_url)??link(c.source_url);}
const isPositive=(x:unknown)=>{const n=money(x);return n!==null&&n>0;};
function evidence(e:ResultWatchEvent,now:Date):Evidence|null{
 const d=obj(e.detail),publishedAt=date(d.publishedAt),sourceUrl=link(d.sourceUrl);
 if(!publishedAt||!sourceUrl||Date.parse(publishedAt)>now.valueOf())return null;
 if(e.kind==="market_opening_logged"&&Array.isArray(d.offers)&&d.offers.length<=100&&d.offers.every(x=>typeof obj(x).bidder==="string"&&String(obj(x).bidder).trim().length>0&&isPositive(obj(x).gross)))
  return {publishedAt,sourceUrl,outcome:"opening",signature:JSON.stringify(d.offers.map(v=>[obj(v).bidder,obj(v).gross]).sort())};
 if(e.kind==="market_award_logged"&&d.outcome==="cancelled"&&typeof d.note==="string"&&d.note.trim())
  return {publishedAt,sourceUrl,outcome:"cancelled",signature:"cancelled"};
 if(e.kind==="market_award_logged"&&d.outcome==="selected"&&typeof d.bidder==="string"&&d.bidder.trim()&&isPositive(d.gross))
  return {publishedAt,sourceUrl,outcome:"selected",signature:JSON.stringify([d.bidder,d.gross])};
 return null;
}
function latest(rows:ResultWatchEvent[],now:Date,c:ResultWatchCase):{value:Evidence|null;uncertain:boolean}{
 if(!rows.length)return {value:null,uncertain:false};
 const valid=rows.map(e=>evidence(e,now));
 // Incomplete/invalid histories do not count as a conclusive result.
 if(valid.some(x=>x===null))return {value:null,uncertain:true};
 const all=valid as Evidence[];
 const ordered=all.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));const v=ordered[0];
 if(ordered.some(x=>x.publishedAt===v.publishedAt&&x.signature!==v.signature))return {value:null,uncertain:true};
 const deadline=date(c.offer_deadline),revision=date(c.source_revision_published_at);
 if(!deadline||((v.outcome!=="cancelled")&&Date.parse(v.publishedAt)<Date.parse(deadline))||(revision&&Date.parse(v.publishedAt)<Date.parse(revision)))return {value:null,uncertain:true};
 return {value:v,uncertain:false};
}
/** Same strict chronology rules as the result watch; selected only, never hypothetical prices. */
export function selectedAwardEvidence(c:ResultWatchCase,rows:ResultWatchEvent[],now:Date){
 const result=latest(rows.filter(r=>r.kind==="market_award_logged"),now,c);
 return !result.uncertain&&result.value?.outcome==="selected"?{publishedAt:result.value.publishedAt,sourceUrl:result.value.sourceUrl}:null;
}
export function checkScope(c:ResultWatchCase){return {deadline:date(c.offer_deadline),revision:date(c.source_revision_published_at),sourceUrl:caseWatchSource(c)};}
function checked(rows:ResultWatchEvent[],c:ResultWatchCase,now:Date):Check|null{
 const scope=checkScope(c);
 return rows.filter(r=>r.kind==="result_watch_checked").flatMap(r=>{
  const d=obj(r.detail),at=date(r.created_at),sourceUrl=link(d.sourceUrl);
  return at&&Date.parse(at)<=now.valueOf()&&sourceUrl&&sourceUrl===scope.sourceUrl&&d.deadline===scope.deadline&&d.revision===scope.revision&&(d.outcome==="not_found"||d.outcome==="unavailable")?[{at,outcome:d.outcome,sourceUrl} as Check]:[];
 }).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0]??null;
}
export function nextWatchDay(now:Date,last:Check|null){
 const slot=warsawSlot(now),reviewedToday=last&&warsawSlot(new Date(last.at)).date===slot.date;
 const next=slot.hour>=20||reviewedToday;
 return {day:next?new Date(Date.parse(slot.date+"T12:00:00Z")+86400000).toISOString().slice(0,10):slot.date,dueToday:!reviewedToday};
}
export function buildResultWatch(cases:ResultWatchCase[],events:ResultWatchEvent[],total:number,eventTruncated:boolean,now:Date){
 const scoped=cases.slice(0,RESULT_WATCH_CASE_LIMIT).filter(c=>(RESULT_WATCH_STATUSES as readonly string[]).includes(c.status)&&date(c.offer_deadline)&&Date.parse(c.offer_deadline)<=now.valueOf());
 const ids=new Set(scoped.map(c=>c.id)),byCase=new Map<string,ResultWatchEvent[]>();
 for(const e of events.slice(0,RESULT_WATCH_EVENT_LIMIT)){if(!ids.has(e.tender_id))continue;const list=byCase.get(e.tender_id)??[];list.push(e);byCase.set(e.tender_id,list);}
 const rows=scoped.map(c=>{
  const list=byCase.get(c.id)??[],opening=latest(list.filter(e=>e.kind==="market_opening_logged"),now,c),award=latest(list.filter(e=>e.kind==="market_award_logged"),now,c),lastCheck=checked(list,c,now);
  const review=nextWatchDay(now,lastCheck);
  let status:WatchStatus;
  if(eventTruncated)status="history_incomplete";
  else if(award.uncertain)status="review";
  else if(award.value?.outcome==="selected"||award.value?.outcome==="cancelled")status=award.value.outcome;
  else if(opening.uncertain)status="review";
  else status=opening.value?"awaiting_award":"awaiting_opening";
  const final=status==="selected"||status==="cancelled";
  return {id:c.id,title:c.title,reference:c.reference,status,phase:c.status,deadline:c.offer_deadline,sourceUrl:caseWatchSource(c),opening:opening.value?{publishedAt:opening.value.publishedAt,sourceUrl:opening.value.sourceUrl}:null,award:award.value?{publishedAt:award.value.publishedAt,sourceUrl:award.value.sourceUrl,outcome:award.value.outcome}:null,lastCheck,nextReviewDay:final?null:review.day,dueToday:!final&&review.dueToday,scope:checkScope(c)};
 }).sort((a,b)=>Number(b.dueToday)-Number(a.dueToday)||Date.parse(a.deadline)-Date.parse(b.deadline)||a.id.localeCompare(b.id));
 return {asOf:now.toISOString(),checkedCases:scoped.length,total,eventTruncated,caseTruncated:scoped.length<total,rows,totals:{awaiting:rows.filter(r=>!["selected","cancelled"].includes(r.status)).length,selected:rows.filter(r=>r.status==="selected").length,cancelled:rows.filter(r=>r.status==="cancelled").length}};
}

/** Strict cancellation, scoped to a complete history for one case. */
export function cancelledAwardEvidence(c:ResultWatchCase,rows:ResultWatchEvent[],now:Date){
 const awards=rows.filter(r=>r.kind==="market_award_logged");
 const result=latest(awards,now,c);
 if(result.uncertain||result.value?.outcome!=="cancelled")return null;
 const matches=awards.filter(r=>{const e=evidence(r,now);return e?.publishedAt===result.value?.publishedAt&&e?.outcome==="cancelled";});
 if(matches.length!==1)return null;
 return {eventId:matches[0].id,publishedAt:result.value.publishedAt,sourceUrl:result.value.sourceUrl};
}
