import {describe,it,expect} from "vitest";
import {previewBulkEstimateEdit,bulkEstimateBlock} from "../lib/tenders/bulk-estimate-edit";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const a:EstimateRow={id:"a",label:"Kostka",unit:"m2",reference:"KNR 1",quantity:20,source:"boq",applies_to:["boq","full"],material:50,labor_hours:1,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed",price_reference:"Oferta dostawcy 10.12"};
const b:EstimateRow={...a,id:"b",source:"design",label:"Projekt",applies_to:["design","full"],material:30};
const c:EstimateRow={...a,id:"c",source:"added",label:"Uzupełnienie",applies_to:["full"],pricing_state:"pending",material:0};
const input:EstimateInput={rows:[a,b,c],labor_rate:30,overhead:20,profit:10,revision:2,scope_checks:{}};
describe("bulk estimate preview",()=>{
 it("changes exact selected rows, previews impact on all 3 variants without mutating input",()=>{
  const p=previewBulkEstimateEdit(input,"full",["a","b"],{field:"material",mode:"percent",value:-20});
  expect(p.ok).toBe(true);if(!p.ok)return;
  expect(p.next.rows.map(x=>x.material)).toEqual([40,24,0]);expect(input.rows.map(x=>x.material)).toEqual([50,30,0]);
  expect(p.next.rows[0].price_reference).toContain("Oferta dostawcy 10.12");expect(p.next.rows[0].note).toContain("Korekta zbiorcza");
  expect(p.next.overhead).toBe(20);expect(p.next.profit).toBe(10);expect(p.resetScope).toBe(true);
  expect(p.after.variants.boq.pricedSubtotal-p.before.variants.boq.pricedSubtotal).toBe(-200);
  expect(p.after.variants.design.pricedSubtotal-p.before.variants.design.pricedSubtotal).toBe(-120);
  expect(p.after.variants.full.pricedSubtotal-p.before.variants.full.pricedSubtotal).toBe(-320);
 });
 it("keeps pending price pending, prohibits zero quantity and invalid/hidden/duplicate IDs",()=>{
  const p=previewBulkEstimateEdit(input,"full",["c"],{field:"material",mode:"set",value:20});
  expect(p.ok&&p.next.rows[2].pricing_state).toBe("pending");expect(p.ok&&p.after.variants.full.pendingRows.length).toBe(1);
  const legacy={...c,pricing_state:undefined,material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0};
  const old=previewBulkEstimateEdit({...input,rows:[a,b,legacy]},"full",["c"],{field:"material",mode:"set",value:20});
  expect(old.ok&&old.next.rows[2].pricing_state).toBe("pending");expect(old.ok&&old.after.variants.full.pendingRows.length).toBe(1);
  expect(previewBulkEstimateEdit(input,"boq",["c"],{field:"material",mode:"set",value:20}).ok).toBe(false);
  expect(previewBulkEstimateEdit(input,"full",["a","a"],{field:"material",mode:"set",value:20}).ok).toBe(false);
  expect(previewBulkEstimateEdit(input,"full",["a"],{field:"quantity",mode:"set",value:0}).ok).toBe(false);
  expect(previewBulkEstimateEdit(input,"full",["a"],{field:"material",mode:"percent",value:-101}).ok).toBe(false);
  expect(previewBulkEstimateEdit(input,"full",["a"],{field:"material",mode:"set",value:50}).ok).toBe(false);
 });
 it("rejects entire mixed selection with protected evidence, never silently skips rows",()=>{
  const rich={...b,shared_cost_basis:"Wspólna zweryfikowana podstawa"};
  expect(bulkEstimateBlock(rich)).toContain("powiązaną");
  const p=previewBulkEstimateEdit({...input,rows:[a,rich,c]},"full",["a","b"],{field:"material",mode:"set",value:10});
  expect(p.ok).toBe(false);if(!p.ok)expect(p.blocked?.map(x=>x.id)).toEqual(["b"]);
  expect(a.material).toBe(50);
 });
});
