import {externalLink} from "./policy";
/** Input is scoped to one case/kind and ordered by recorded_at/id descending.
 * Prefer the latest declared source publication, then latest recording for a
 * same-time correction. An undated newest record cannot establish chronology.
 * Bounded reads must be labelled as a sample if truncated. */
export const MARKET_HISTORY_LIMIT=50;
export type ObservationRow={detail:unknown;created_at?:string|null};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
export function observationPublication(detail:unknown):string|null{
 const value=object(detail).publishedAt;
 return typeof value==="string"&&Number.isFinite(Date.parse(value))?value:null;
}
export function latestPublication<T extends ObservationRow>(records:readonly T[]):T|null{
 const first=records[0];if(!first)return null;
 const firstDate=observationPublication(first.detail);
 if(!firstDate)return first;
 let latest=first,at=Date.parse(firstDate);
 for(const record of records.slice(1)){
  const published=observationPublication(record.detail);
  if(published&&Date.parse(published)>at){latest=record;at=Date.parse(published);}
 }
 return latest;
}
export function marketHistory<T extends ObservationRow&{id:string}>(records:readonly T[]){
 const sample=records.slice(0,MARKET_HISTORY_LIMIT),latest=latestPublication(sample);
 return {latest,history:sample.map(row=>{const detail=object(row.detail);return {id:row.id,publishedAt:observationPublication(row.detail),recordedAt:row.created_at??null,current:row===latest,sourceUrl:typeof detail.sourceUrl==="string"?externalLink(detail.sourceUrl):null,outcome:detail.outcome==="selected"||detail.outcome==="cancelled"?detail.outcome:null,offerCount:Array.isArray(detail.offers)&&detail.offers.length<=100?detail.offers.length:null};}),truncated:records.length>MARKET_HISTORY_LIMIT};
}
