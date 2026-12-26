import {describe,it,expect} from "vitest";
import {appendSupplyReply,buildSupplyPack,duplicateSupplyPack,readSupplyBook,recipeSupplyLines,replyValidity,supplyCurrent,supplyDraft,SUPPLY_REQUEST_KEY} from "../lib/tenders/supply-requests";
import {calculateCostRecipe,type CostRecipe} from "../lib/tenders/cost-recipe";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const actor="10000000-0000-4000-8000-000000000001",id="10000000-0000-4000-8000-000000000002",rid="10000000-0000-4000-8000-000000000003",at="2026-12-26T01:00:00.000Z";
const row:EstimateRow={id:"P1",label:"Montaż rurociągu DN100",reference:"PZT 1",document_revision:"R2",unit:"m",quantity:20,source:"boq",applies_to:["boq","design","full"],material:0,labor_hours:0,equipment:0,transport:1,disposal:0,other:0,pricing_state:"pending"};
const recipe:CostRecipe={version:1,label:row.label,unit:row.unit,quantity:20,materials:[{name:"Rura PE DN100",unit:"m",consumption:1,waste:5,purchaseIncrement:6,price:42,delivery:"separate",source:"Cena prywatna 42 PLN"},{name:"Złączka DN100",unit:"szt.",consumption:.2,waste:0,purchaseIncrement:1,price:300,delivery:"included",source:"Oferta prywatna 300 PLN"}],labor:[{name:"Montaż",hours:.5,source:"Wydajność prywatna"}],noMaterialReason:"",noLaborReason:"",transport:1,deliveryNote:"Transport sprawdzony",reviewed:true};
const calc=calculateCostRecipe(recipe)!;
const input:EstimateInput={revision:7,rows:[{...row,cost_recipe:recipe,material:calc.materialUnit,labor_hours:calc.unitHours},{...row,id:"P2",label:"Wykop",unit:"m3",quantity:50},{...row,id:"P3",applies_to:["boq"]}],overhead:20,profit:25,labor_rate:30};
const manual={rowId:"P2",materialIndex:null,name:"Piasek na podsypkę",unit:"t",required:13,purchased:15,basis:"Przekrój PZT i gęstość zweryfikowane"};
const raw={name:"Pakiet sanitarny",industry:"sanitary",revision:7,documentKey:"[]",selections:[{rowId:"P1",materialIndex:0},{rowId:"P1",materialIndex:1},manual],confirmed:true};
const reply={supplier:"Dostawca testowy",source:"Oferta nr 123",received:"2026-12-26",expires:"2027-01-03",coverage:"partial",scope:"Bez transportu",amount:1234.56,priceType:"net",confirmed:true};
describe("supplier material RFQ",()=>{
 it("extracts exact recipe material quantities, distinguishes purchase packaging and manual material, excludes all internal prices",()=>{
  expect(recipeSupplyLines(input.rows[0])).toMatchObject([{required:21,purchased:24,name:"Rura PE DN100",unit:"m"},{required:4,purchased:4,name:"Złączka DN100",unit:"szt."}]);
  const pack=buildSupplyPack(raw,input,"[]",actor,at,id)!;expect(pack.lines[2]).toMatchObject({name:"Piasek na podsypkę",required:13,purchased:15,unit:"t",mode:"manual",rowId:"P2"});
  const draft=supplyDraft(pack);expect(draft).toContain("24 m");expect(draft).toContain("21 m");expect(draft).toContain("15 t");expect(draft).not.toContain("42 PLN");expect(draft).not.toContain("300 PLN");expect(draft).not.toContain("Wydajność");expect(draft).not.toContain("Pakiet sanitarny");
  expect(duplicateSupplyPack({schema:1,packs:[pack]},{...pack,lines:[...pack.lines].reverse()})).toBe(true);
  expect(readSupplyBook({[SUPPLY_REQUEST_KEY]:{schema:1,packs:[pack]}})).toEqual({schema:1,packs:[pack]});
 });
 it("rejects stale document/revision, missing recipe, duplicated scope, wrong unit assumptions and non-FULL rows",()=>{
  for(const candidate of [{...raw,revision:8},{...raw,documentKey:"wrong"},{...raw,confirmed:false},{...raw,selections:[{rowId:"P3",materialIndex:0}]},{...raw,selections:[{rowId:"P2",materialIndex:0}]},{...raw,selections:[{...manual,purchased:12}]},{...raw,selections:[{...manual,basis:""}]},{...raw,selections:[{...manual,rowId:"P1"}]},{...raw,selections:[manual,manual]}])expect(buildSupplyPack(candidate,input,"[]",actor,at,id)).toBeNull();
  expect(buildSupplyPack(raw,{...input,rows:[{...input.rows[0],quantity:22},...input.rows.slice(1)]},"[]",actor,at,id)).toBeNull();
  const pack=buildSupplyPack(raw,input,"[]",actor,at,id)!;expect(supplyCurrent(pack,7,"[]",0)).toBe(true);expect(supplyCurrent(pack,8,"[]",0)).toBe(false);expect(supplyCurrent(pack,7,"[]",1)).toBe(false);
 });
 it("records manually reviewed responses, expiry, partial scope and explicit amount basis without changing original pack or costs",()=>{
  const pack=buildSupplyPack(raw,input,"[]",actor,at,id)!;const book={schema:1 as const,packs:[pack]},next=appendSupplyReply(book,id,reply,actor,at,rid,"2026-12-26")!;
  expect(pack.replies).toHaveLength(0);expect(next.packs[0].replies[0]).toMatchObject({supplier:reply.supplier,amount:1234.56,priceType:"net",coverage:"partial"});
  expect(replyValidity(next.packs[0].replies[0],"2027-01-03")).toContain("Ważna");expect(replyValidity(next.packs[0].replies[0],"2027-01-04")).toBe("Wygasła");
  expect(appendSupplyReply(next,id,reply,actor,at,rid,"2026-12-26")).toBeNull();
  for(const r of [{...reply,amount:123.456},{...reply,priceType:null},{...reply,received:"2026-12-27"},{...reply,confirmed:false},{...reply,expires:"2027-02-31"},{...reply,scope:""}])expect(appendSupplyReply(book,id,r,actor,at,rid,"2026-12-26")).toBeNull();
  expect(appendSupplyReply(book,id,{...reply,expires:null,amount:null,priceType:null},actor,at,rid,"2026-12-26")?.packs[0].replies[0]).toMatchObject({expires:null,amount:null});
 });
});
