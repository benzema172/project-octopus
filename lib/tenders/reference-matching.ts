import {companyEvidenceStatus,type CompanyEvidence,type CompanyEvidenceState} from "./company-evidence";
import {validPurchaseDate} from "./material-purchase-basis";
import {money} from "./market-comparison";
export type ReferenceCriterion={count:number;phrases:string[];from:string;to:string;basis:"net"|"gross"|"none";minimum:number|null};
export type ReferenceCandidate={record:CompanyEvidence;workKey:string|null;checks:{scope:"match"|"review";completion:"match"|"outside"|"unknown";value:"match"|"below"|"unknown"|"not_required";valuedScope:"match"|"review"|"not_required";evidence:"current"|"review"|"expired"};status:"candidate"|"review"|"outside";duplicate:boolean};
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLocaleLowerCase("pl-PL").replace(/ł/g,"l").replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/gu," ");
const literal=(haystack:string,needle:string)=>(" "+fold(haystack)+" ").includes(" "+fold(needle)+" ");
export function parseReferenceCriterion(raw:unknown):ReferenceCriterion|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const x=raw as Record<string,unknown>;
 if(Object.keys(x).length!==6||!["count","phrases","from","to","basis","minimum"].every(k=>Object.hasOwn(x,k))||typeof x.count!=="number"||!Number.isInteger(x.count)||x.count<1||x.count>10||!Array.isArray(x.phrases)||x.phrases.length<1||x.phrases.length>5||!x.phrases.every(v=>typeof v==="string"&&v.length<=120&&fold(v).length>=3)||new Set(x.phrases.map(fold)).size!==x.phrases.length||
 !validPurchaseDate(x.from)||!validPurchaseDate(x.to)||x.from>x.to||
 (x.basis!=="net"&&x.basis!=="gross"&&x.basis!=="none")||
 (x.basis==="none"?x.minimum!==null:money(x.minimum)===null||Number(x.minimum)<=0))return null;
 return {count:x.count,phrases:x.phrases.map(s=>s.trim()),from:x.from,to:x.to,basis:x.basis,minimum:x.minimum as number|null};
}
export function referenceCandidates(state:CompanyEvidenceState,criterion:ReferenceCriterion,today:string):ReferenceCandidate[]{
 if(!parseReferenceCriterion(criterion)||!validPurchaseDate(today))return [];
 const records=state.records.filter(r=>r.type==="reference"&&!r.archived);
 const keys=records.map(r=>r.referenceWork?.workIdentifier?fold(r.referenceWork.workIdentifier):null);
 return records.map((r,i)=>{
  const w=r.referenceWork,workKey=keys[i]||null,completion=w?.completedOn;
  const value=criterion.basis==="net"?r.valueNet:criterion.basis==="gross"?w?.valueGross:null;
  const status=companyEvidenceStatus(r,today);
  const checks:ReferenceCandidate["checks"]={
   scope:criterion.phrases.every(p=>literal(r.scope,p))?"match":"review",
   completion:!completion||!validPurchaseDate(completion)||completion>today?"unknown":completion<criterion.from||completion>criterion.to?"outside":"match",
   value:criterion.basis==="none"?"not_required":value==null||money(value)===null?"unknown":money(value)!<money(criterion.minimum)!?"below":"match",
   valuedScope:criterion.basis==="none"?"not_required":w?.valuedScope&&criterion.phrases.every(p=>literal(w.valuedScope!,p))?"match":"review",
   evidence:status==="current"||status==="soon"?"current":status==="expired"?"expired":"review",
  };
  const duplicate=!!workKey&&keys.filter(k=>k===workKey).length>1;
  const outside=checks.completion==="outside"||checks.value==="below";
  const candidate=!!workKey&&checks.scope==="match"&&checks.completion==="match"&&["match","not_required"].includes(checks.value)&&["match","not_required"].includes(checks.valuedScope)&&checks.evidence==="current";
  return {record:r,workKey,checks,status:outside?"outside":candidate?"candidate":"review",duplicate} as ReferenceCandidate;
 }).sort((a,b)=>({candidate:0,review:1,outside:2}[a.status]-{candidate:0,review:1,outside:2}[b.status])||a.record.title.localeCompare(b.record.title,"pl"));
}
/** Never add values across contracts. Even a candidate remains a human-reviewed shortlist, not qualification. */
export function referenceSelection(candidates:readonly ReferenceCandidate[],ids:readonly string[],required:number){
 const wanted=new Set(ids),rows=candidates.filter(r=>wanted.has(r.record.id)),keys=new Set<string>();
 if(rows.length!==wanted.size)return {valid:false,count:0,shortlistCount:0,required};
 for(const row of rows){if(row.status!=="candidate"||!row.workKey||keys.has(row.workKey))return {valid:false,count:0,shortlistCount:0,required};keys.add(row.workKey);}
 return {valid:true,count:rows.length,shortlistCount:Math.min(rows.length,required),required};
}
