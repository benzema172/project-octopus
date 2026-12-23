import {latestPublication} from "./market-chronology";
import {money} from "./market-comparison";
import {tenderStatuses,externalLink,type TenderStatus} from "./policy";
export const BUYER_HISTORY_LIMIT=25, BUYER_AWARD_LIMIT=100;
type CaseRow={id:string;title:string;buyer:string;status:string;source_url?:string|null;offer_deadline?:string|null;published_at?:string|null};
type EventRow={tender_id:string|null;detail:unknown;created_at?:string|null};
type Award={outcome:"cancelled"|"selected";sourceUrl:string;publishedAt:string;bidder?:string;gross?:number};
export type BuyerHistoryRow={id:string;title:string;status:TenderStatus;sourceUrl:string|null;offerDeadline:string|null;publishedAt:string|null;award:Award|null};
export type BuyerHistory={buyer:string|null;total:number|null;cases:BuyerHistoryRow[];eventsTruncated:boolean};
function date(v:unknown){return typeof v==="string"&&Number.isFinite(Date.parse(v))?v:null;}
function parseAward(raw:unknown):Award|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const v=raw as Record<string,unknown>,source=typeof v.sourceUrl==="string"?externalLink(v.sourceUrl):null,at=date(v.publishedAt);
 if(!source||!at)return null;
 if(v.outcome==="cancelled")return {outcome:"cancelled",sourceUrl:source,publishedAt:at};
 if(v.outcome!=="selected"||typeof v.bidder!=="string"||!v.bidder.trim()||v.bidder.trim().length>250)return null;
 const cents=money(v.gross);
 return cents!==null&&cents>0?{outcome:"selected",sourceUrl:source,publishedAt:at,bidder:v.bidder.trim(),gross:cents/100}:null;
}
/** Rows supplied by an authorized workspace-only exact-buyer query. Latest source publication wins; newest recording breaks ties. Invalid selected records remain unknown. */
export function buyerHistory(buyer:string,currentId:string,rows:readonly CaseRow[],events:readonly EventRow[],total:number|null):BuyerHistory{
 if(!buyer.trim())return {buyer:null,total:0,cases:[],eventsTruncated:false};
 const valid=rows.filter(r=>r.id!==currentId&&r.buyer===buyer&&(tenderStatuses as readonly string[]).includes(r.status)).slice(0,BUYER_HISTORY_LIMIT);
 const ids=new Set(valid.map(r=>r.id)),awards=new Map<string,EventRow[]>();
 for(const e of events.slice(0,BUYER_AWARD_LIMIT)){
  if(!e.tender_id||!ids.has(e.tender_id))continue;
  const group=awards.get(e.tender_id)??[];group.push(e);awards.set(e.tender_id,group);
 }
 return {buyer,total:Number.isSafeInteger(total)&&total!>=valid.length?total:null,eventsTruncated:events.length>BUYER_AWARD_LIMIT,cases:valid.map(r=>({id:r.id,title:r.title,status:r.status as TenderStatus,sourceUrl:r.source_url?externalLink(r.source_url):null,offerDeadline:date(r.offer_deadline),publishedAt:date(r.published_at),award:parseAward(latestPublication(awards.get(r.id)??[])?.detail)}))};
}
