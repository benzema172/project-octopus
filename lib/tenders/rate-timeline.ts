import {rateSimilarity} from "./rate-preview";
export const RATE_TIMELINE_LIMIT=8;
const fields=["material","labor_hours","equipment","transport","disposal","other"] as const;
const object=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const value=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1e12;
export type RateTimelineEntry={revision:number;savedAt:string;label:string;unit:string;quantity:number;direct:number;source:string;laborRate:number;laborHours:number;deltaFromPrevious:number|null};
export type RateTimeline={entries:RateTimelineEntry[];revisionsRead:number;totalRevisions:number|null;partial:boolean;ignored:number};
type Revision={revision:unknown;created_at:unknown;rows:unknown;labor_rate:unknown};
const round=(n:number)=>Math.round(n*100)/100;
export function rateTimeline(revisions:readonly Revision[],rowId:string,label:string,unit:string,totalRevisions:number|null,now=new Date()):RateTimeline{
 const entries:RateTimelineEntry[]=[];let ignored=0;
 const read=revisions.slice(0,RATE_TIMELINE_LIMIT),seen=new Set<number>(),duplicated=new Set<number>();
 for(const v of read){if(typeof v.revision==="number"){if(seen.has(v.revision))duplicated.add(v.revision);seen.add(v.revision);}}
 for(const v of read){
  if(typeof v.revision!=="number"||!Number.isSafeInteger(v.revision)||v.revision<1||duplicated.has(v.revision)||typeof v.created_at!=="string"||!Number.isFinite(Date.parse(v.created_at))||Date.parse(v.created_at)>now.valueOf()||!value(v.labor_rate)||!Array.isArray(v.rows)||v.rows.length>750){ignored++;continue;}
  const candidates=v.rows.map(object).filter(r=>r.id===rowId);if(candidates.length!==1){ignored++;continue;}
  const r=candidates[0];
  if(typeof r.label!=="string"||typeof r.unit!=="string"||rateSimilarity(label,unit,r.label,r.unit)?.kind!=="exact"||r.pricing_state!=="confirmed"||typeof r.price_reference!=="string"||!r.price_reference.trim()||!value(r.quantity)||r.quantity<=0||!fields.every(k=>value(r[k]))){ignored++;continue;}
  const direct=Number(r.material)+Number(r.labor_hours)*v.labor_rate+Number(r.equipment)+Number(r.transport)+Number(r.disposal)+Number(r.other);
  if(!Number.isFinite(direct)||direct<=0||direct>1e12){ignored++;continue;}
  entries.push({revision:v.revision,savedAt:v.created_at,label:r.label,unit:r.unit,quantity:r.quantity,direct:round(direct),source:r.price_reference.trim().slice(0,500),laborRate:v.labor_rate,laborHours:Number(r.labor_hours),deltaFromPrevious:null});
 }
 entries.sort((a,b)=>b.revision-a.revision);
 // Do not assume prices from an absent or invalid revision. A delta compares
 // the nearest earlier confirmed, exactly same row only, not a market movement.
 for(let i=0;i<entries.length-1;i++)entries[i].deltaFromPrevious=round(entries[i].direct-entries[i+1].direct);
 return {entries,revisionsRead:read.length,totalRevisions,partial:totalRevisions===null||totalRevisions>read.length||ignored>0,ignored};
}
