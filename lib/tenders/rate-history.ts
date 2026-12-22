import type { EstimateRow } from "./estimates";

export const RATE_HISTORY_LIMIT=20;
export const RATE_RESULT_LIMIT=5;
const fields=["material","labor_hours","equipment","transport","disposal","other"] as const;
export type RateComponents=Pick<EstimateRow,(typeof fields)[number]>;
export type RateSuggestion=RateComponents&{
  tenderId:string;rowId:string;revision:number;savedAt:string;source:string;label:string;unit:string;previousLaborRate:number;tenderTitle?:string;
};
type Revision={tender_id:string;revision:number;created_at:string;snapshot:unknown};
const normalize=(value:string)=>value.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
const valid=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};

/** A suggestion is an exact label+unit match from the latest visible revision
 * of a different tender. Explicit confirmed pricing and source provenance are required.
 * No global fallback, no quantities, no automatically selected result. */
export function historicalRates(revisions:readonly Revision[],label:string,unit:string,currentTender:string):RateSuggestion[]{
  if(normalize(label).length<3||!normalize(unit))return [];
  const output:RateSuggestion[]=[];
  const seen=new Set<string>();
  for(const entry of revisions.slice(0,RATE_HISTORY_LIMIT)){
    if(entry.tender_id===currentTender||seen.has(entry.tender_id)||!Number.isInteger(entry.revision)||entry.revision<1||!Number.isFinite(Date.parse(entry.created_at)))continue;
    seen.add(entry.tender_id);
    const snapshot=obj(entry.snapshot),wage=snapshot.labor_rate;
    if(!Array.isArray(snapshot.rows)||!valid(wage))continue;
    const ids=new Map<string,number>();
    for(const item of snapshot.rows.slice(0,750)){
      const row=obj(item);
      if(typeof row.id==="string")ids.set(row.id,(ids.get(row.id)??0)+1);
    }
    for(const item of snapshot.rows.slice(0,750)){
      const row=obj(item);
      if(typeof row.id!=="string"||ids.get(row.id)!==1||typeof row.label!=="string"||typeof row.unit!=="string"||
        normalize(row.label)!==normalize(label)||normalize(row.unit)!==normalize(unit)||row.pricing_state!=="confirmed"||
        typeof row.price_reference!=="string"||!row.price_reference.trim()||!valid(row.quantity)||row.quantity<=0||
        !fields.every(k=>valid(row[k]))||!fields.some(k=>(row[k] as number)>0))continue;
      const costs=Object.fromEntries(fields.map(k=>[k,row[k]])) as RateComponents;
      output.push({...costs,tenderId:entry.tender_id,rowId:row.id,revision:entry.revision,savedAt:entry.created_at,
        source:row.price_reference.trim().slice(0,500),label:row.label,unit:row.unit,previousLaborRate:wage});
      if(output.length>=RATE_RESULT_LIMIT)return output;
    }
  }
  return output;
}
