import {cancelledAwardEvidence,type ResultWatchCase,type ResultWatchEvent} from "./result-watch";
import {classifyTenderValue,positivePln,type TenderValue} from "./value";
import {classifyPlannedValue,officialPlanUrl,type PlannedTenderValue} from "./planned-value";
import {externalLink} from "./policy";
import {publicCaseLink} from "./platform-messages";
import {money} from "./market-comparison";
export const REISSUE_KIND="tender_reissue_linked",REISSUE_HISTORY_CAP=60,REISSUE_GRAPH_CAP=1000;
const obj=(x:unknown)=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const text=(x:unknown,max:number)=>typeof x==="string"&&x.trim()&&x.length<=max&&!/[\x00-\x1f\x7f]/u.test(x)?x.trim():null;
const date=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const safe=(v:unknown)=>typeof v==="string"&&v.length<=2048?externalLink(v):null;
export type ReissueCase=ResultWatchCase&TenderValue&PlannedTenderValue&{buyer:string|null;source:string;external_id:string;published_at:string|null;updated_at:string;worksite_set?:unknown;location_review_status?:string|null};
export type ReissueAmount={label:string;amount:number;basis:"net"|"gross";sourceUrl:string};
export type ReissueSide={id:string;reference:string;title:string;buyer:string;source:string;externalId:string;publicUrl:string;publishedAt:string;version:string;amounts:ReissueAmount[]};
function side(c:ReissueCase,events:ResultWatchEvent[],now:Date):ReissueSide|null{
 const reference=text(c.reference,250),title=text(c.title,350),buyer=text(c.buyer,250),source=text(c.source,50),externalId=text(c.external_id,300),publicUrl=publicCaseLink(c.procedure_url)||publicCaseLink(c.source_url),publishedAt=date(c.published_at),version=date(c.updated_at);
 if(!reference||!title||!buyer||!source||!externalId||!publicUrl||!publishedAt||!version)return null;
 const amounts:ReissueAmount[]=[];
 if(classifyTenderValue(c)&&c.value_basis&&c.value_kind&&c.value_source_url)amounts.push({label:c.value_kind,amount:positivePln(c.value_pln)!,basis:c.value_basis,sourceUrl:safe(c.value_source_url)!});
 // Separate verified plan value only when it is the active plan evidence per existing validator.
 if(classifyPlannedValue(c)&&c.planned_value_source_url)amounts.push({label:"planned",amount:positivePln(c.planned_value_pln)!,basis:"net",sourceUrl:officialPlanUrl(c.planned_value_source_url,c.planned_value_plan_ref)!});
 const opening=events.filter(e=>e.kind==="market_opening_logged").map(e=>{const d=obj(e.detail);const at=date(d?.publishedAt),url=safe(d?.sourceUrl),v=money(d?.budgetGross);const valid=Array.isArray(d?.offers)&&d.offers.length<=100&&d.offers.every(o=>{const z=obj(o);return typeof z?.bidder==="string"&&z.bidder.trim()&&money(z.gross)!==null&&money(z.gross)!>0;});return {at,url,v,valid};});
 if(opening.length&&opening.every(e=>e.valid&&e.at&&e.url&&Date.parse(e.at)>=Date.parse(c.offer_deadline)&&Date.parse(e.at)>=Date.parse(publishedAt)&&Date.parse(e.at)<=now.valueOf()&&(!c.source_revision_published_at||Date.parse(e.at)>=Date.parse(c.source_revision_published_at)))){
  const latest=opening.sort((a,b)=>Date.parse(b.at!)-Date.parse(a.at!))[0];
  if(latest.v!==null&&latest.v>0&&opening.filter(e=>e.at===latest.at).every(e=>e.v===latest.v&&e.url===latest.url))amounts.push({label:"opening_budget",amount:latest.v/100,basis:"gross",sourceUrl:latest.url!});
 }
 return {id:c.id,reference,title,buyer,source,externalId,publicUrl,publishedAt,version,amounts};
}
function mentions(quote:string,ref:string){
 // Exact token boundaries, no prefix/substring matches between procedure numbers.
 const escaped=ref.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 return new RegExp("(^|[^\\p{L}\\p{N}./_-])"+escaped+"($|[^\\p{L}\\p{N}./_-])","u").test(quote);
}
export function reviewReissue(previous:ReissueCase,current:ReissueCase,previousEvents:ResultWatchEvent[],currentEvents:ResultWatchEvent[],input:unknown,now:Date){
 const x=obj(input),old=side(previous,previousEvents,now),next=side(current,currentEvents,now);
 if(!x||!old||!next||previousEvents.length>REISSUE_HISTORY_CAP||currentEvents.length>REISSUE_HISTORY_CAP||old.id===next.id||old.reference===next.reference||old.buyer!==next.buyer||old.publicUrl===next.publicUrl||(old.source===next.source&&old.externalId===next.externalId))return null;
 const cancellation=cancelledAwardEvidence(previous,previousEvents,now);
 if(!cancellation||cancellation.publishedAt<old.publishedAt||next.publishedAt<=cancellation.publishedAt||next.publishedAt>now.toISOString())return null;
 const quote=text(x.quote,1200),sourceUrl=publicCaseLink(x.sourceUrl);
 if(x.confirmed!==true||x.previousReference!==old.reference||x.currentReference!==next.reference||!quote||!sourceUrl||sourceUrl!==next.publicUrl||!mentions(quote,old.reference)||!mentions(quote,next.reference)||!/ponown|ponowion|ponowie|powtórz|wznowion/iu.test(quote)||/\b(?:nie|bez)\s+(?:będzie\s+)?(?:ponow|powtórz|wznow)/iu.test(quote))return null;
 return {previous:old,current:next,cancellation,quote,sourceUrl,verification:"manual_source_review" as const};
}
export type ReissueLink=NonNullable<ReturnType<typeof reviewReissue>>;
export function linkGraphSafe(rows:{tender_id:string;detail:unknown}[],old:string,next:string){
 if(rows.length>REISSUE_GRAPH_CAP)return false;
 const parents=new Map<string,string>();
 for(const row of rows){const d=obj(row.detail),p=obj(d?.previous),n=obj(d?.current);if(typeof p?.id!=="string"||n?.id!==row.tender_id||parents.has(row.tender_id))return false;parents.set(row.tender_id,p.id);}
 if(parents.has(next)&&parents.get(next)!==old)return false;
 const seen=new Set([next]);let at:string|undefined=old;
 while(at){if(seen.has(at))return false;seen.add(at);at=parents.get(at);}
 return true;
}
