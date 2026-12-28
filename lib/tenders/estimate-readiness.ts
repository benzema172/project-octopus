import {calculateEstimates,ESTIMATE_VARIANTS,type EstimateStatus} from "./estimates";
import {deadlineTimestamp} from "./offer-review";
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const count=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
const status=(n:unknown):n is EstimateStatus=>n==="ready"||n==="review"||n==="incomplete";
const positiveRevision=(n:unknown):n is number=>count(n)&&n>0;
export type EstimateReadiness={revision:number;createdAt:string|null;status:EstimateStatus;errors:number;warnings:number;variants:{variant:"boq"|"design"|"full";status:EstimateStatus;priced:number;pending:number;directCost:number|null;subtotal:number}[]};
/** One exact saved revision, not the user's draft or previous snapshot. Do
 * not transfer cost rows into the decision controller. */
export function estimateReadiness(raw:unknown):EstimateReadiness|null{
 const row=obj(raw),snapshot=obj(row.snapshot);
 if(!positiveRevision(row.revision)||!Array.isArray(snapshot.rows)||snapshot.rows.length>750)return null;
 const result=calculateEstimates({...snapshot,revision:row.revision,scope_checks:snapshot.scope_checks??{}});
 const at=typeof row.created_at==="string"&&deadlineTimestamp(row.created_at)!==null?row.created_at:null;
 return {revision:row.revision,createdAt:at,status:result.status,errors:result.issues.filter(i=>i.severity==="error").length,warnings:result.issues.filter(i=>i.severity==="warning").length,variants:ESTIMATE_VARIANTS.map(variant=>{const v=result.variants[variant];return {variant,status:v.status,priced:v.rows.length,pending:v.pendingRows.length,directCost:v.directCost,subtotal:v.pricedSubtotal};})};
}
export function readEstimateReadiness(value:unknown,expected:number):EstimateReadiness|null{
 const x=obj(value),money=(n:unknown)=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
 if(x.revision!==expected||!positiveRevision(x.revision)||!status(x.status)||!count(x.errors)||!count(x.warnings)||!(x.createdAt===null||typeof x.createdAt==="string"&&deadlineTimestamp(x.createdAt)!==null)||!Array.isArray(x.variants)||x.variants.length!==3)return null;
 if(!ESTIMATE_VARIANTS.every((variant,i)=>{const v=obj((x.variants as unknown[])[i]);return v.variant===variant&&status(v.status)&&count(v.priced)&&count(v.pending)&&money(v.subtotal)&&(v.status==="incomplete"?v.directCost===null:money(v.directCost));}))return null;
 return x as unknown as EstimateReadiness;
}
