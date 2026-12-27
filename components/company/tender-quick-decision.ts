import {canTransitionTender,type TenderStatus} from "../../lib/tenders/policy";
export type QuickDecisionCase={id:string;title:string;status:TenderStatus;updated_at?:string|null};
export type QuickTarget="formal"|"observed"|"rejected";
export type QuickAction={target:QuickTarget;label:string;primary?:boolean};
export type QuickDecisionState={id:string;version:string;target:QuickTarget;state:"working"|"complete"|"failed"};
export function hasQuickCaseVersion(row:QuickDecisionCase):row is QuickDecisionCase&{updated_at:string}{return typeof row.updated_at==="string"&&row.updated_at.length<=80&&Number.isFinite(Date.parse(row.updated_at));}
export function quickDecisionActions(row:QuickDecisionCase,canWrite:boolean):QuickAction[]{
 if(!canWrite||!hasQuickCaseVersion(row))return [];
 const result:QuickAction[]=[];
 if(row.status==="new"||row.status==="observed")result.push({target:"formal",label:"Bierz 1",primary:true});
 if(row.status==="new"||row.status==="formal")result.push({target:"observed",label:"Obserwuj"});
 if(row.status==="new"||row.status==="formal"||row.status==="observed")result.push({target:"rejected",label:"Odrzuć"});
 return result.filter(a=>canTransitionTender(row.status,a.target));
}
export function quickDecisionAllowed(row:QuickDecisionCase,target:QuickTarget,canWrite:boolean){return quickDecisionActions(row,canWrite).some(a=>a.target===target);}
