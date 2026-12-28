import {describe,it,expect} from "vitest";
import {tenderDecisionBrief,FORMAL_FIELDS} from "../lib/tenders/decision-brief";
import {estimateReadiness,readEstimateReadiness} from "../lib/tenders/estimate-readiness";
import {requiredFacts} from "../lib/tenders/required-facts";
const now=Date.parse("2026-12-28T15:00:00Z");
const base={status:"detailed",formal_checklist:Object.fromEntries(Object.keys(FORMAL_FIELDS).map(k=>[k,true])),offer_deadline:"2027-01-05T08:00:00Z",location:"inside" as const,documentCount:2,pendingClarifications:0,questionStatuses:[],estimateRevision:1};
const row={id:"r1",source:"boq",applies_to:["boq","design","full"],label:"Pozycja testowa",unit:"m",quantity:20,material:30,labor_hours:1,equipment:0,transport:0,disposal:0,other:0};
const snapshot={rows:[row],labor_rate:30,overhead:0,profit:0};
const saved={revision:1,created_at:"2026-12-27T15:00:00Z",snapshot};
describe("controller evidence and exact revision",()=>{
 it("a date-only offer is not an expired midnight deadline",()=>{
  const r=tenderDecisionBrief({...base,offer_deadline:"2026-12-28",site_visit_at:"2026-12-28"},now);
  expect(r.items.find(i=>i.id==="deadline")).toMatchObject({level:"review",title:"Zapisano datę bez potwierdzonej godziny ofert"});
  expect(r.items.find(i=>i.id==="visit")?.level).toBe("review");
 });
 it("shows plan separately, incomplete worksite and partial history even if booleans are checked",()=>{
  const facts=requiredFacts({id:"case",title:"Łekno",status:"detailed",offer_deadline:base.offer_deadline,source_url:"https://example.test/tender",work_location:"Łekno",planned_value_pln:1000,planned_value_plan_ref:"2026/BZP 00000001/01/P",planned_value_position:"1.1.1",planned_value_source_url:"https://example.test/plan",planned_value_evidence:"potwierdzenie",planned_value_recorded_at:"2026-12-27T08:00:00Z"});
  // Required facts are derived independently; candidate plan is not confirmed tender value.
  expect(facts.amount.state).not.toBe("known");
  const history={documents:{read:2,total:9,partial:true},questions:{read:0,total:3,partial:true},events:{read:50,total:51,partial:true}};
  const r=tenderDecisionBrief({...base,facts:{...facts,amount:{state:"review",kind:"plan",label:"Plan netto - nie potwierdza budżetu tego postępowania",amount:1000,basis:"net"}},history,excerptCount:1,pendingClarifications:null,scopeState:"ready",scopePartial:true,evidence:{book:"unknown",package:"stale"},estimateReview:{state:"pending"}},now);
  expect(r.items.map(i=>i.id)).toEqual(expect.arrayContaining(["amount","location","documents","history-documents","history-questions","history-events","scope","swz","package","estimate","clarifications"]));
  expect(r.items.find(i=>i.id==="amount")?.title).toBe("Kwota tylko z planu");
  expect(r.items.find(i=>i.id==="clarifications")?.anchor).toBe("tender-clarification-queue");
  expect(r.items.find(i=>i.id==="history-questions")?.anchor).toBe("tender-question-panel");
 });
 it("exact saved three variants only and no fabricated complete cost",()=>{
  const r=estimateReadiness(saved)!;
  expect(r.variants.map(v=>[v.variant,v.status,v.directCost])).toEqual([["boq","ready",1200],["design","ready",1200],["full","ready",1200]]);
  expect(readEstimateReadiness(r,1)).toEqual(r);expect(readEstimateReadiness(r,2)).toBeNull();
  const partial=estimateReadiness({...saved,snapshot:{...snapshot,rows:[{...row,applies_to:["boq","design"]}]}})!;
  expect(partial.variants[2]).toMatchObject({status:"incomplete",directCost:null,subtotal:0});
  const brief=tenderDecisionBrief({...base,estimateReview:{state:"current",data:partial}},now);
  expect(brief.items.find(i=>i.id==="estimate")).toMatchObject({level:"urgent",anchor:"tender-estimate-header"});
  expect(estimateReadiness({...saved,snapshot:{...snapshot,rows:Array(751).fill(row)}})).toBeNull();
 });
 it("flags stale source newer than estimate, without changing prices",()=>{
  const data=estimateReadiness(saved)!;
  const r=tenderDecisionBrief({...base,estimateReview:{state:"current",data},latestDocumentAt:"2026-12-28T08:00:00Z",pendingClarifications:1},now);
  expect(r.items[0].id).toBe("clarifications");
  expect(r.items.find(i=>i.id==="estimate-source")?.description).toContain("Sam czas zapisu");
  expect(tenderDecisionBrief({...base,estimateRevision:2,estimateReview:{state:"current",data}},now).items.find(i=>i.id==="estimate")?.title).toContain("Nie potwierdzono");
 });
 it("never fetches or requires estimate before second decision; closed case has no live risk",()=>{
  const r=tenderDecisionBrief({...base,status:"formal",estimateReview:{state:"unavailable"},evidence:{book:"missing",package:"missing"}},now);
  expect(r.items.some(i=>["estimate","swz","package"].includes(i.id))).toBe(false);
  expect(tenderDecisionBrief({...base,status:"archived",pendingClarifications:2},now).items).toEqual([]);
 });
});
