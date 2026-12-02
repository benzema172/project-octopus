export type Row = Record<string, unknown>;
export type RoutingInput = { mode: "gemini" | "deterministic"; recommendation: string; confidence: number; riskScore: number; gross: number; threshold: number; reviewType: string; incomplete: boolean };
export function planCouncil(input: RoutingInput): "primary" | "independent" | "full" {
  if (input.mode !== "gemini" || input.incomplete || input.reviewType === "duplicate_candidate" || input.reviewType === "source_conflict" || input.gross >= input.threshold || input.recommendation === "manual_review" || input.riskScore > .35 || input.confidence < .8) return "full";
  return input.confidence < .965 || input.riskScore > .18 ? "independent" : "primary";
}
export function strongIndependentAgreement(a: {recommendation:string;recommendedProjectId:string|null;confidence:number;riskScore:number}, b: typeof a) {
  return a.recommendation === b.recommendation && a.recommendedProjectId === b.recommendedProjectId && b.confidence >= .965 && b.riskScore <= .18 && a.recommendation !== "manual_review";
}
export function numeric(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value); return Number.isFinite(n) ? n : null;
}
export function evidenceSummary(fields: Array<{status:string;source?:{quote?:string;locator?:string;origin?:string;verification?:string}|null}>) {
  const verified=fields.filter(f=>f.status==="verified").length;
  const supported=fields.filter(f=>f.status==="supported").length;
  const missing=fields.filter(f=>f.status==="missing").length;
  const conflict=fields.filter(f=>f.status==="conflict").length;
  const located=fields.filter(f=>Boolean(f.source?.quote && f.source?.locator)).length;
  return {total:fields.length,verified,supported,missing,conflict,located,verifiedCoverage:fields.length?verified/fields.length:null,sourceCoverage:fields.length?located/fields.length:null};
}
export function auditLinks(allocations:Row[], invoices:Row[], lines:Row[], boq:Row[], stock:Row[], materialRequests:Row[], options:{finance:boolean;warehouse:boolean}) {
  const invoiceIds = new Set(invoices.map(r=>String(r.id)));
  const lineById = new Map(lines.map(r=>[String(r.id),r]));
  const boqIds = new Set(boq.map(r=>String(r.id)));
  const stockIds = new Set(stock.map(r=>String(r.id)));
  const findings:Array<{code:string;entityId:string;severity:"warning"|"critical"}>=[];
  const add=(code:string,id:unknown,severity:"warning"|"critical"="warning")=>findings.push({code,entityId:String(id),severity});
  if(options.finance) for(const row of allocations) {
    if(String(row.source_type)==="invoice"){
      if(!invoiceIds.has(String(row.source_id))) add("invoice_source_missing",row.id,"critical");
      if(row.source_line_id){
        const line=lineById.get(String(row.source_line_id));
        if(!line || String(line.invoice_id)!==String(row.source_id))add("invoice_line_mismatch",row.id,"critical");
      }
    }
    if(row.boq_item_id && !boqIds.has(String(row.boq_item_id)))add("allocation_boq_mismatch",row.id,"critical");
    if(!row.boq_item_id && String(row.status)==="approved")add("allocation_without_boq",row.id);
  }
  if(options.warehouse) for(const row of materialRequests){
    if(row.stock_item_id && !stockIds.has(String(row.stock_item_id)))add("stock_reference_missing",row.id,"critical");
    if(row.boq_item_id && !boqIds.has(String(row.boq_item_id)))add("material_boq_mismatch",row.id,"critical");
  }
  return {checkedAllocations:allocations.length,checkedMaterialRequests:materialRequests.length,findings};
}
export function assessCompleteness(requirements:Row[], documents:Row[], evidence:Row[], protocols:Row[], projectRequirements:Row[]) {
  const docIds=new Set(documents.map(row=>String(row.id)));
  const mandatory=requirements.filter(row=>row.required!==false);
  const completed=mandatory.filter(row=>row.status==="complete" && (!row.document_id || docIds.has(String(row.document_id))));
  const outstanding=mandatory.filter(row=>!completed.includes(row)).map(row=>({id:row.id,title:row.title,category:row.category,dueAt:row.due_at,reason:row.document_id&&!docIds.has(String(row.document_id))?"source_document_missing":"requirement_open"}));
  const openEvidence=evidence.filter(row=>["missing","submitted"].includes(String(row.status)));
  const openProtocols=protocols.filter(row=>["required","draft"].includes(String(row.status)));
  const openRequirements=projectRequirements.filter(row=>["required","proposed","draft"].includes(String(row.status)));
  return {required:mandatory.length,completed:completed.length,percent:mandatory.length?100*completed.length/mandatory.length:null,outstanding,openEvidence,openProtocols,openRequirements};
}
export function estimateRisk(input:{budget:number|null;actual:number|null;committed:number|null;accepted:number|null;plannedValue:number|null;deadline:string|null;today:string;activities:Row[];currencyVerified:boolean}) {
  const {budget,actual,committed,accepted,plannedValue}=input;
  const progress=accepted!==null&&plannedValue!==null&&plannedValue>0&&accepted>=0&&accepted<=plannedValue?accepted/plannedValue:null;
  // Value of accepted work is a proxy, not a physical progress measurement.
  const canEstimate=input.currencyVerified&&budget!==null&&budget>0&&actual!==null&&actual>0&&committed!==null&&committed>=0&&progress!==null&&progress>=.1&&progress<1;
  const eac=canEstimate?Math.max(actual!+committed!,actual!/progress!):null;
  const overdue=input.activities.filter(row=>typeof row.planned_finish==="string"&&row.planned_finish.slice(0,10)<input.today&&!row.actual_finish&&!["completed","cancelled","done"].includes(String(row.status)));
  const critical=overdue.filter(row=>row.critical===true);
  const deadlinePassed=Boolean(input.deadline&&input.deadline<input.today);
  return {method:"accepted_value_proxy_scenario_not_prediction",progress,budget:input.currencyVerified?budget:null,actual:input.currencyVerified?actual:null,estimateAtCompletion:eac,variance:eac!==null&&budget!==null?eac-budget:null,overdueActivities:overdue.map(row=>({id:row.id,title:row.title,plannedFinish:row.planned_finish,critical:row.critical===true})),criticalOverdue:critical.length,deadlinePassed,currencyVerified:input.currencyVerified,financialEstimateAvailable:eac!==null};
}
