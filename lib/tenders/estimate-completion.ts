import {calculateEstimates,ESTIMATE_VARIANTS,type EstimateInput,type EstimateRow,type EstimateVariant} from "./estimates";
import {reconcileEstimateVariants} from "./estimate-reconciliation";

const canonical=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const components=["material","labor_hours","equipment","transport","disposal","other"] as const;
export type CompletionProblem={message:string;rowId?:string;variant?:EstimateVariant};
const hasText=(v?:string|null)=>Boolean(v?.trim());
const keys=(r:EstimateRow)=>["label:"+canonical(r.label),...(hasText(r.reference)?["reference:"+canonical(r.reference!)]:[])].map(k=>canonical(r.unit)+"|"+k);

/** Conservative proposal: reuse this exact row, not a copied rate or newly invented work.
 * Collisions anywhere in the source documents (not just FULL) require manual reconciliation. */
export function fullAssemblyCandidates(input:EstimateInput,reconciliation=reconcileEstimateVariants(input)):EstimateRow[]{
  const counts=new Map<string,number>(),ids=new Map<string,number>();
  for(const row of input.rows){ids.set(row.id,(ids.get(row.id)??0)+1);for(const key of keys(row))counts.set(key,(counts.get(key)??0)+1);}
  const possibleOverlaps=new Set(reconciliation.rows.filter(r=>r.hintCount>0).map(r=>r.row.id));
  const supportedRows=calculateEstimates({...input,overhead:0,profit:0}).variants;
  const validIds=new Set([...supportedRows.boq.rows,...supportedRows.design.rows].map(line=>line.row.id));
  return input.rows.filter(r=>r.source!=="added"&&r.applies_to.includes(r.source)&&!r.applies_to.includes("full")&&
    ids.get(r.id)===1&&!possibleOverlaps.has(r.id)&&!hasText(r.full_scope_note)&&r.quantity>0&&r.pricing_state==="confirmed"&&validIds.has(r.id)&&hasText(r.reference)&&hasText(r.price_reference)&&
    keys(r).every(key=>counts.get(key)===1));
}
export function addConfirmedToFull(input:EstimateInput,id:string):EstimateInput{
  if(!fullAssemblyCandidates(input).some(r=>r.id===id))return input;
  return {...input,scope_checks:{},rows:input.rows.map(r=>r.id===id?{...r,applies_to:[...r.applies_to,"full"],full_scope_note:null}:r)};
}
export function reviewEstimateCompletion(input:EstimateInput){
  // Scope and pricing gate always uses direct costs; offer markups have no effect on base.
  const result=calculateEstimates({...input,overhead:0,profit:0,scope_checks:input.scope_checks??{}});
  const deductionIds=new Set(Object.values(result.variants).flatMap(v=>v.rows.filter(l=>l.row.historical_deduction).map(l=>l.row.id)));
  const problems:CompletionProblem[]=result.issues.map(i=>({message:i.message,rowId:i.rowId,variant:i.variant}));
  for(const row of input.rows){
    if(row.source!=="added"&&!row.applies_to.includes(row.source))
      problems.push({message:"Pozycja źródłowa nie należy do swojego wariantu: "+row.label,rowId:row.id,variant:row.source});
    if(row.pricing_state!=="confirmed")problems.push({message:"Potwierdź wszystkie koszty pozycji: "+row.label,rowId:row.id});
    if(!(row.quantity>0)&&!deductionIds.has(row.id))problems.push({message:"Sprawdź dodatni obmiar pozycji: "+row.label,rowId:row.id});
    if(!hasText(row.reference))problems.push({message:"Brak źródła zakresu: "+row.label,rowId:row.id});
    if(!hasText(row.price_reference))problems.push({message:"Brak źródła ceny: "+row.label,rowId:row.id});
    if(components.every(k=>row[k]===0)&&!hasText(row.note))
      problems.push({message:"Uzasadnij jawnie zerowy koszt: "+row.label,rowId:row.id});
  }
  for(const variant of ["boq","design"] as const)if(!input.rows.some(row=>row.source===variant&&row.applies_to.includes(variant)))
    problems.push({message:"Brak pozycji z własnego źródła wariantu "+(variant==="boq"?"przedmiar":"projekt")+".",variant});
  const reconciliation=reconcileEstimateVariants(input);
  return {ready:problems.length===0,problems,candidates:fullAssemblyCandidates(input,reconciliation),reconciliation,net:ESTIMATE_VARIANTS.map(variant=>({variant,direct:result.variants[variant].directCost,pricedSubtotal:result.variants[variant].pricedSubtotal}))};
}
/** A compact manifest of the three base costs only; never export a 'complete' total if any gate fails. */
export function exportConfirmedBaseSummary(input:EstimateInput):string|null{
  const review=reviewEstimateCompletion(input);
  if(!review.ready||review.net.some(v=>v.direct===null))return null;
  const names={boq:"Przedmiar",design:"Projekt",full:"Pełny zakres"};
  return "\uFEFFWariant;Koszt bezpośredni netto PLN;Stawka r-g PLN;Rewizja\r\n"+review.net.map(v=>[names[v.variant],v.direct!.toFixed(2).replace(".",","),input.labor_rate.toString().replace(".",","),input.revision??0].join(";")).join("\r\n")+"\r\n";
}
