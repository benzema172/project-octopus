import {describe,expect,it} from "vitest";
import {planCouncil,strongIndependentAgreement,assessCompleteness,auditLinks,auditInvoiceAllocationTotals,estimateRisk,evidenceSummary} from "../lib/intelligence/advanced";
import {readFileSync} from "node:fs";
describe("Octopus advanced intelligence",()=>{
 const base={mode:"gemini" as const,recommendation:"assign_project",confidence:.98,riskScore:.1,gross:100,threshold:25000,reviewType:"project_assignment",incomplete:false};
 it("only bypasses escalation for supported low-risk inputs",()=>{
  expect(planCouncil(base)).toBe("primary");
  expect(planCouncil({...base,confidence:.9})).toBe("independent");
  expect(planCouncil({...base,mode:"deterministic"})).toBe("full");
  expect(planCouncil({...base,reviewType:"duplicate_candidate"})).toBe("full");
  expect(planCouncil({...base,incomplete:true})).toBe("full");
  expect(planCouncil({...base,gross:25000})).toBe("full");
  expect(strongIndependentAgreement({...base,recommendedProjectId:"a"},{...base,recommendedProjectId:"b"})).toBe(false);
 });
 it("finds missing invoice references, wrong line parent and invalid BOQ",()=>{
  const r=auditLinks([{id:"a",source_type:"invoice",source_id:"x",source_line_id:"l",boq_item_id:"b",status:"approved"}],[],[{id:"l",invoice_id:"y"}],[],[],[],{finance:true,warehouse:false});
  expect(r.findings.map(f=>f.code)).toEqual(["invoice_source_missing","invoice_line_mismatch","allocation_boq_mismatch"]);
 });
 it("does not mark a missing source as completed or empty checklist as perfect",()=>{
  expect(assessCompleteness([{id:"a",status:"complete",document_id:"x"}],[],[],[],[]).completed).toBe(0);
  expect(assessCompleteness([],[],[],[],[]).percent).toBeNull();
 });
 it("checks explicitly linked material requests and company invoice net totals",()=>{
  const req={id:"r",requirement_type:"material_application",status:"required"};
  expect(assessCompleteness([],[],[],[],[req],[{source_requirement_id:"r",status:"draft"}]).unresolvedMaterials[0].reason).toBe("material_request_not_approved");
  expect(assessCompleteness([],[],[],[],[req],[{source_requirement_id:"r",status:"approved"}]).unresolvedMaterials).toHaveLength(0);
  const r=auditInvoiceAllocationTotals([{id:"a",source_id:"i",source_line_id:"l",amount:40,allocation_basis:"net",allocation_scope:"unassigned"}],[{id:"i",net_amount:50}],[{id:"l",invoice_id:"i",net_amount:50}]);
  expect(r.unassignedAllocations).toBe(1);
  expect(r.findings).toEqual([{code:"net_allocation_difference",entityId:"line:l",difference:-10}]);
 });
 it("does not forecast without verified inputs and marks overdue critical work",()=>{
  const r={budget:1000,actual:600,committed:100,accepted:500,plannedValue:1000,deadline:"2026-12-01",today:"2026-12-02",activities:[{id:"s",planned_finish:"2026-12-01",status:"active",critical:true}],currencyVerified:true};
  expect(estimateRisk(r).estimateAtCompletion).toBe(1200);
  expect(estimateRisk({...r,currencyVerified:false}).estimateAtCompletion).toBeNull();
  expect(estimateRisk({...r,accepted:0}).estimateAtCompletion).toBeNull();
  expect(estimateRisk(r).criticalOverdue).toBe(1);
 });
 it("distinguishes verified and supported fields, preserves empty uncertainty",()=>{
  expect(evidenceSummary([]).verifiedCoverage).toBeNull();
  expect(evidenceSummary([{status:"verified",source:{quote:"1",locator:"p.1"}},{status:"supported"}]).verifiedCoverage).toBe(.5);
 });
 it("keeps the diagnostics read-only, scoped and role-checked",()=>{
  const source=readFileSync("app/api/company/intelligence/route.ts","utf8");
  expect(source).toContain('domain:"finance",level:"read",projectId');
  expect(source).toContain('domain:"warehouse",level:"read",projectId');
  expect(source).toContain('project.workspace_id!==workspaceId');
  expect(source).not.toContain("export async function POST");
 });
 it("does not count deterministic fallback as provider evidence",()=>{
  const source=readFileSync("lib/ai/multi-ai-core.ts","utf8");
  expect(source).toContain('base.mode === "gemini" ?');
  expect(source).toContain('if (error) throw new Error("Nie udało się zapisać dowodu głosu AI:');
  expect(source).toContain("...base.sourceEvidence");
 });
});
