/** Historical observations only. A missing match is not proof of a local tender,
 * nor proof that the original still needs recovery today. No network access. */
export const UNMATCHED_UPDATE_LIMIT=100;
const NUMBERS={bzp:/^\d{4}\/BZP \d{8}\/\d{2}$/,ted:/^\d{1,9}-\d{4}$/};
const REF={bzp:/^(?:ocds-148610-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|\d{4}\/BZP \d{8})$/i,ted:/^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|\d{1,9}-\d{4})$/i};
export const UNMATCHED_REASONS={invalid_deadline:"Niespójny dowód terminu",conflicting_link:"Sprzeczne identyfikatory sprawy",ambiguous_reference:"Niejednoznaczny identyfikator procedury",missing_link:"Brak rozpoznanego powiązania",not_found:"Nie znaleziono pasującej sprawy w rejestrze"} as const;
type Reason=keyof typeof UNMATCHED_REASONS;
type Source=keyof typeof NUMBERS;
export type UnmatchedObservation={source:Source,number:string,prior:string|null,reference:string|null,publishedAt:string|null,sourceUrl:string,reason:Reason};
type Incoming={source:unknown,external_id:unknown,prior_external_id?:unknown,reference?:unknown,published_at?:unknown,source_url?:unknown};
const exact=(v:unknown,re:RegExp)=>typeof v==="string"&&re.test(v)?v:null;
const iso=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
function supportedSource(v:unknown):v is Source{return v==="bzp"||v==="ted";}
function safeNoticeUrl(source:Source,number:string,url:unknown){
 const canonical=source==="bzp"?`https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/${encodeURIComponent(number)}`:`https://ted.europa.eu/pl/notice/-/detail/${number}`;
 // Preserve the official object URL when the actual scanner supplied it.
 if(source==="bzp"&&typeof url==="string"&&/^https:\/\/ezamowienia\.gov\.pl\/mo-client-board\/bzp\/notice-details\/id\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(url))return url;
 return canonical;
}
export function captureUnmatchedUpdate(n:Incoming,reason:Reason):UnmatchedObservation|null{
 if(!supportedSource(n.source))return null;
 const number=exact(n.external_id,NUMBERS[n.source]);if(!number)return null;
 const prior=exact(n.prior_external_id,NUMBERS[n.source]);
 return {source:n.source,number,prior:prior===number?null:prior,reference:exact(n.reference,REF[n.source]),publishedAt:iso(n.published_at),sourceUrl:safeNoticeUrl(n.source,number,n.source_url),reason};
}
export function unmatchedReason(flags:{invalidDeadline?:boolean,conflict:boolean,ambiguous:boolean,hasLink:boolean}):Reason{
 return flags.invalidDeadline?"invalid_deadline":flags.conflict?"conflicting_link":flags.ambiguous?"ambiguous_reference":flags.hasLink?"not_found":"missing_link";
}
export type UnmatchedLedger={version:1,total:number,omitted:number,items:UnmatchedObservation[]};
export function unmatchedLedger(total:number,items:UnmatchedObservation[]):UnmatchedLedger{
 const unique=[...new Map(items.map(item=>[`${item.source}:${item.number}`,item])).values()].slice(0,UNMATCHED_UPDATE_LIMIT);
 return {version:1,total,omitted:Math.max(0,total-unique.length),items:unique};
}
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const count=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
export type LedgerRun={id?:string;run_key?:string;status?:string;finished_at?:string;summary?:unknown};
export type UnmatchedRunView={id:string,at:string,total:number,ledger:UnmatchedLedger|null};
export function readUnmatchedRuns(runs:readonly LedgerRun[]):UnmatchedRunView[]{
 return runs.slice(0,20).flatMap(run=>{
  const summary=object(run.summary),at=iso(run.finished_at),total=count(summary?.unmatchedUpdates);
  if(!at||!run.id||total===null||run.status==="running")return [];
  const raw=object(summary?.unmatchedUpdateLedger);let ledger:UnmatchedLedger|null=null;
  if(raw?.version===1&&raw.total===total&&Array.isArray(raw.items)&&raw.items.length<=UNMATCHED_UPDATE_LIMIT){
   const items=raw.items.flatMap(v=>{
    const row=object(v);if(!row||typeof row.reason!=="string"||!Object.hasOwn(UNMATCHED_REASONS,row.reason))return [];
    const item=captureUnmatchedUpdate({source:row.source,external_id:row.number,prior_external_id:row.prior,reference:row.reference,published_at:row.publishedAt,source_url:row.sourceUrl},row.reason as Reason);
    return item?[item]:[];
   });
   const parsed=unmatchedLedger(total,items);
   if(items.length===raw.items.length&&parsed.items.length<=total&&parsed.omitted===raw.omitted&&parsed.items.length===items.length)ledger=parsed;
  }
  return [{id:run.id,at,total,ledger}];
 }).sort((a,b)=>b.at.localeCompare(a.at));
}
