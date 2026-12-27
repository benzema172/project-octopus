import {describe,it,expect} from "vitest";
import {suggestEstimateTrade,groupedEstimateCosts} from "../lib/tenders/estimate-grouping";
import {calculateEstimates,type EstimateRow} from "../lib/tenders/estimates";
const r=(id:string,label:string,source:EstimateRow["source"]="boq",over:Partial<EstimateRow>={}):EstimateRow=>({id,label,reference:"KNR 1",unit:"m2",quantity:1,source,applies_to:source==="boq"?["boq","full"]:source==="design"?["design","full"]:["full"],material:12.34,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed",...over});
const rows=[r("a","Kostka brukowa"),r("b","Montaż instalacji kanalizacyjnej","design",{material:20.01}),r("c","Transport urobku","added",{material:3.33}),r("d","Zasilanie elektryczne przepompowni","added",{material:4.44}),r("e","Płytki podłogowe","boq",{pricing_state:"pending",material:0})];
describe("reconciled estimate source and tentative trade groups",()=>{
 it("keeps explicit, tentative, common and conflicting evidence separate",()=>{
  expect(suggestEstimateTrade(r("a","Płytki podłogowe"))).toEqual({group:"construction",evidence:"suggested"});
  expect(suggestEstimateTrade(r("a","Montaż","boq",{reference:"Branża sanitarna, pozycja 2"}))).toEqual({group:"sanitary",evidence:"explicit"});
  expect(suggestEstimateTrade(r("a","Kabel zasilający przepompownię"))).toEqual({group:"unassigned",evidence:"conflict"});
  expect(suggestEstimateTrade(r("a","Wywożenie urobku"))).toEqual({group:"unassigned",evidence:"unknown"});
  expect(suggestEstimateTrade(r("a","Podbudowa projekt"))).toEqual({group:"unassigned",evidence:"unknown"});
  expect(suggestEstimateTrade(r("a","Montaż kanalizacji","boq",{reference:"Branża elektryczna"}))).toEqual({group:"unassigned",evidence:"conflict"});
 });
 it("reconciles exact cents, keeps pending separate and counts shared costs once",()=>{
  const result=calculateEstimates({rows,labor_rate:30,overhead:20,profit:10}),full=result.variants.full,g=groupedEstimateCosts(full,rows);
  expect(g.reconciled).toBe(true);expect(g.complete).toBe(false);expect(g.priced).toBe(4);expect(g.pending).toBe(1);expect(g.subtotalCents).toBe(4012);
  expect(g.bySource.boq).toMatchObject({cents:1234,pending:1});expect(g.bySource.design.cents).toBe(2001);expect(g.bySource.added.cents).toBe(777);
  expect(g.byTrade.road.cents).toBe(1234);expect(g.byTrade.sanitary.cents).toBe(2001);expect(g.byTrade.unassigned).toMatchObject({cents:777,conflict:1,unknown:1});
  expect(g.byTrade.construction.pending).toBe(1);
 });
 it("partitions only selected variant, never reports invalid group totals as complete",()=>{
  const result=calculateEstimates({rows,labor_rate:30,overhead:0,profit:0});const boq=result.variants.boq,scope=rows.filter(x=>x.applies_to.includes("boq"));
  const g=groupedEstimateCosts(boq,scope);expect(g.subtotalCents).toBe(1234);expect(g.bySource.design.priced).toBe(0);
  expect(groupedEstimateCosts({...boq,pricedSubtotal:999},scope).reconciled).toBe(false);
  expect(groupedEstimateCosts(boq,[...scope,scope[0]]).reconciled).toBe(false);
  expect(groupedEstimateCosts(boq,[...scope,r("other","Kabel")]).excluded).toBe(1);
 });
});
