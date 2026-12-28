import {deductionMatchesRow} from "./historical-deduction";
import {calculateEstimates,ESTIMATE_VARIANTS,type EstimateInput,type EstimateRow} from './estimates';
export const HISTORICAL_ESTIMATE_IMPORT_MAX_BYTES=2_000_000;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x:unknown,max:number):x is string=>typeof x==='string'&&!!x.trim()&&x.length<=max;
const permitted=(o:Record<string,unknown>,keys:string[])=>Object.keys(o).every(k=>keys.includes(k));
const BZP=/^\d{4}\/BZP \d{8}\/01$/;
const procedure=/^https:\/\/ezamowienia\.gov\.pl\/mp-client\/search\/list\/ocds-148610-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const modelKeys=['id','label','reference','unit','quantity','source','applies_to','material','labor_hours','equipment','transport','disposal','other','note','pricing_state','document_revision','price_reference','full_scope_note','shared_cost_basis','historical_deduction'];
const rowTextKeys=['reference','note','document_revision','price_reference','full_scope_note','shared_cost_basis'];
/** Historical inputs are a private local draft, never an approved new quote.
 * Unknown extra fields, mismatched source identity, or any unexplained discrepancy is rejected. Legacy Excel rounding at
 * exactly half a grosz is retained as source evidence and shown separately. */
export function parseHistoricalEstimateImport(value:unknown,identity:{externalId?:string|null;procedureUrl?:string|null}){
 if(!obj(value)||!permitted(value,['format','externalId','procedureUrl','sourceFile','sourceSha256','sourceDate','expectedTotalsCents','originalLineCents','estimate'])||value.format!=='tenderloop-historical-estimate-v1'||!text(value.externalId,30)||!BZP.test(value.externalId)||!text(value.procedureUrl,180)||!procedure.test(value.procedureUrl)||!(value.externalId===identity.externalId||value.procedureUrl===identity.procedureUrl)||Boolean(identity.externalId&&BZP.test(identity.externalId)&&value.externalId!==identity.externalId)||Boolean(identity.procedureUrl&&procedure.test(identity.procedureUrl)&&value.procedureUrl!==identity.procedureUrl)||!text(value.sourceFile,250)||/[/\\\x00-\x1f]/u.test(value.sourceFile)||typeof value.sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(value.sourceSha256)||typeof value.sourceDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value.sourceDate)||!Number.isFinite(Date.parse(value.sourceDate))||new Date(Date.parse(value.sourceDate)).toISOString().slice(0,10)!==value.sourceDate)return null;
 const e=value.estimate,totals=value.expectedTotalsCents,original=value.originalLineCents;
 if(!obj(e)||!permitted(e,['rows','labor_rate','overhead','profit'])||!Array.isArray(e.rows)||e.rows.length<1||e.rows.length>750||e.labor_rate!==30||e.overhead!==0||e.profit!==0||!obj(original)||Object.keys(original).length!==e.rows.length||!obj(totals)||Object.keys(totals).sort().join(',')!=='boq,design,full'||ESTIMATE_VARIANTS.some(v=>!Number.isSafeInteger(totals[v])||Number(totals[v])<=0))return null;
 for(const row of e.rows){
  if(!obj(row)||!permitted(row,modelKeys)||!text(row.id,150)||!Object.hasOwn(original,row.id)||!Number.isSafeInteger(original[row.id])||!text(row.label,1500)||!text(row.unit,40)||!text(row.reference,600)||!text(row.price_reference,1000)||row.pricing_state!=='confirmed'||typeof row.quantity!=='number'||row.quantity===0||rowTextKeys.some(k=>row[k]!==undefined&&row[k]!==null&&!text(row[k],k==='note'?3000:1000)))return null;
  if(row.quantity<0||row.historical_deduction!==undefined){
   const d=deductionMatchesRow(row.historical_deduction,row);
   if(!d||d.sourceFile!==value.sourceFile||d.sourceSha256!==value.sourceSha256||d.sourceDate!==value.sourceDate||d.sourceLaborRate!==e.labor_rate||d.sourceLineCents!==original[row.id])return null;
  }else if(Number(original[row.id])<0)return null;
 }
 const estimate:EstimateInput={rows:e.rows as EstimateRow[],labor_rate:30,overhead:0,profit:0,revision:0,scope_checks:{}};
 const result=calculateEstimates(estimate);
 if(result.issues.some(i=>i.severity==='error'&&!['pending_scope_check','unreconciled_scope'].includes(i.code)))return null;
 const sourceTotals=Object.fromEntries(ESTIMATE_VARIANTS.map(v=>[v,0])) as Record<typeof ESTIMATE_VARIANTS[number],number>,recalculated=Object.fromEntries(ESTIMATE_VARIANTS.map(v=>[v,0])) as typeof sourceTotals,differences=new Map<string,{source:number;calculated:number}>();
 for(const v of ESTIMATE_VARIANTS){
  const lines=result.variants[v].rows;
  if(lines.length!==estimate.rows.filter(r=>r.applies_to.includes(v)).length)return null;
  for(const line of lines){const prior=Number(original[line.row.id]),calc=Math.round(line.lineCost*100);if(Math.abs(prior-calc)>1)return null;sourceTotals[v]+=prior;recalculated[v]+=calc;if(!Number.isSafeInteger(sourceTotals[v])||!Number.isSafeInteger(recalculated[v]))return null;if(prior!==calc)differences.set(line.row.id,{source:prior,calculated:calc});}
  if(sourceTotals[v]!==totals[v]||recalculated[v]!==Math.round(result.variants[v].pricedSubtotal*100))return null;
 }
 estimate.rows=estimate.rows.map(r=>{const diff=differences.get(r.id);return diff?{...r,note:(r.note??'')+` | Zaokrąglenie: źródło ${(diff.source/100).toFixed(2)} zł, przeliczenie ${(diff.calculated/100).toFixed(2)} zł. Nie zmieniano ilości ani stawek.`}:r;});
 return {estimate,sourceFile:value.sourceFile,sourceSha256:value.sourceSha256,sourceDate:value.sourceDate,totals:Object.fromEntries(ESTIMATE_VARIANTS.map(v=>[v,sourceTotals[v]/100])) as typeof sourceTotals,recalculated:Object.fromEntries(ESTIMATE_VARIANTS.map(v=>[v,recalculated[v]/100])) as typeof sourceTotals,roundingRows:differences.size};
}
