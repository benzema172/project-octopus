import {hasQuickCaseVersion,quickDecisionAllowed,type QuickDecisionCase} from "./tender-quick-decision";
export const BULK_CASE_LIMIT=20;
export type BulkTarget="observed"|"rejected";
export type BulkSelection={id:string;version:string};
export type BulkCase=QuickDecisionCase&{updated_at:string};
export type BulkOutcome={id:string;title:string;state:"confirmed"|"unconfirmed"|"not_attempted";reason?:string};
export function bulkEligible(row:QuickDecisionCase,canWrite:boolean):row is BulkCase{
 return canWrite&&(row.status==="new"||row.status==="observed")&&hasQuickCaseVersion(row);
}
export function selectBulkRows(rows:readonly QuickDecisionCase[],canWrite:boolean):BulkSelection[]{
 return rows.filter(r=>bulkEligible(r,canWrite)).slice(0,BULK_CASE_LIMIT).map(r=>({id:r.id,version:r.updated_at!}));
}
export function makeBulkPlan(rows:readonly QuickDecisionCase[],selected:readonly BulkSelection[],target:BulkTarget,canWrite:boolean):BulkCase[]|null{
 if(!canWrite||!["observed","rejected"].includes(target)||!selected.length||selected.length>BULK_CASE_LIMIT||new Set(selected.map(s=>s.id)).size!==selected.length)return null;
 const plan:BulkCase[]=[];for(const choice of selected){const row=rows.find(r=>r.id===choice.id);if(!row||!bulkEligible(row,canWrite)||row.updated_at!==choice.version||!quickDecisionAllowed(row,target,canWrite))return null;plan.push(row);}
 return plan;
}
// Each request uses its exact original version. A failed or ambiguous result is
// not retried automatically: it must be read back before another decision.
export class BulkRequestError extends Error{constructor(message:string,readonly stop:boolean){super(message);}}
export async function executeBulkPlan(plan:readonly BulkCase[],target:BulkTarget,save:(row:BulkCase,target:BulkTarget)=>Promise<unknown>):Promise<BulkOutcome[]>{
 const outcomes:BulkOutcome[]=[];let stopped=false;for(const row of plan){const base={id:row.id,title:row.title};if(stopped){outcomes.push({...base,state:"not_attempted",reason:"Przerwano serię; odśwież dane."});continue;}try{const result=await save(row,target) as {ok?:boolean;tender?:{id?:string;status?:string}};if(result?.ok===true&&result.tender?.id===row.id&&result.tender.status===target){outcomes.push({...base,state:"confirmed"});continue;}outcomes.push({...base,state:"unconfirmed",reason:"Serwer nie potwierdził oczekiwanego rekordu i etapu."});stopped=true;}catch(error){outcomes.push({...base,state:"unconfirmed",reason:error instanceof Error?error.message:"Nie potwierdzono operacji."});stopped=!(error instanceof BulkRequestError)||error.stop;}}
 return outcomes;
}
