import {describe,it,expect} from "vitest";
import {reviewMissingCosts} from "../lib/tenders/missing-cost-review";
import type {EstimateRow,EstimateLine} from "../lib/tenders/estimates";
const row=(id:string,label:string,extra:Partial<EstimateRow>={}):EstimateRow=>({id,label,unit:"m³",quantity:20,source:"boq",applies_to:["full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,...extra});
const line=(r:EstimateRow,n:number):EstimateLine=>({row:r,unitCost:n/r.quantity,lineCost:n});
describe("FULL missing-cost audit",()=>{
 it("not triggered by unrelated work or excavation elsewhere",()=>expect(reviewMissingCosts([row("a","Oprawa"),row("b","Wykopy",{applies_to:["boq"]})],[]).checks).toEqual([]));
 it("distinguishes priced transport, all-zero fee, unconfirmed hire; not generic equipment as power",()=>{
  const a=row("a","Wykop kanalizacji",{equipment:100,transport:40}),b=row("b","Opłata za odbiór urobku",{pricing_state:"confirmed"}),c=row("c","Najem pomp",{pricing_state:"pending",other:100}),d=row("d","Odwodnienie wykopu",{equipment:12});
  const input=[a,b,c,d],before=JSON.stringify(input);const review=reviewMissingCosts(input,[line(a,1000),line(b,0),line(d,240)]);
  const get=(key:string)=>review.checks.find(c=>c.key===key)?.clues;
  expect(get("haul")?.[0]).toMatchObject({state:"priced",component:"transport"});
  expect(get("fees")?.[0]).toMatchObject({state:"zero"});
  expect(get("pump_hire")?.[0]).toMatchObject({state:"unpriced",lineCost:null});
  expect(get("pump_power")).toEqual([]);expect(JSON.stringify(input)).toBe(before);
 });
 it("only flags equal compatible unit and explicit distinct branch excavations",()=>{
  const r=[row("a","Wykop drogowy",{reference:"D-01"}),row("b","Wykop sanitarny",{unit:"m3",reference:"S-01"}),row("c","Wykop elektryczny",{quantity:21}),row("d","Wykop sanitarny",{unit:"m2"}),row("e","Wykop sanitarny",{applies_to:["design"]}),row("f","Wykop",{unit:"m3"})];
  const {overlaps}=reviewMissingCosts(r,[]);
  expect(overlaps).toHaveLength(1);expect([overlaps[0].a.row.id,overlaps[0].b.row.id]).toEqual(["a","b"]);
 });
 it("does not imply a separately priced pump from ordinary paid excavation; handles absent water clues",()=>{
  const a=row("a","Wykopy",{equipment:50});
  const result=reviewMissingCosts([a],[line(a,50)]);
  expect(result.checks.some(c=>c.key==="pump_power")).toBe(false);expect(result.checks.find(c=>c.key==="assess_water")?.clues).toEqual([]);
 });
});
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import TenderMissingCostReview,{estimateRowAnchor} from "../components/company/TenderMissingCostReview";
it("renders actual component, source and anchors without inventing scope or price",()=>{
 const a=row("A-1","Wykop drogowy",{reference:"D-01",transport:10}),b=row("B-1","Wykop sanitarny",{reference:"S-1"});
 const html=renderToStaticMarkup(createElement(TenderMissingCostReview,reviewMissingCosts([a,b],[line(a,200)])));
 expect(html).toContain("#"+estimateRowAnchor(a.id));expect(html).toContain("D-01");expect(html).toContain("S-1");
 expect(html).toContain("Możliwy wspólny obmiar");expect(html).toContain("Nie ma wyceny");
 expect(html).toContain("Nie zmieniamy obmiaru ani cen.");
});
it("distinguishes excavation labour mentioning haul/disposal from the actual separate fund; notes are not paid scope",()=>{
 const a=row("a","Wykopy z wywozem na składowisko",{labor_hours:0.16,reference:"D058"}),b=row("b","Wywóz czystej ziemi",{transport:280,unit:"kurs",quantity:202}),c=row("c","Bramowa taryfa czystej ziemi modelowo",{disposal:60,unit:"t",quantity:4838.31}),d=row("d","Montaż przewodu",{labor_hours:1,note:"Wykop, najem pomp oraz odbiór urobku poza ceną."}),e=row("e","Systemowe boksy do wykopów",{equipment:800,unit:"box-mies.",quantity:8});
 const r=reviewMissingCosts([a,b,c,d,e],[line(a,96),line(b,56560),line(c,290298.6),line(d,600),line(e,6400)]);const get=(key:string)=>r.checks.find(c=>c.key===key)?.clues??[];
 expect(get("haul").find(c=>c.row.id==="a")).toMatchObject({state:"zero",component:"transport"});expect(get("fees").find(c=>c.row.id==="a")).toMatchObject({state:"zero",component:"disposal"});
 expect(get("haul").find(c=>c.row.id==="b")?.state).toBe("priced");expect(get("fees").find(c=>c.row.id==="c")?.state).toBe("priced");
 expect(get("pump_hire").some(c=>c.row.id==="d")).toBe(false);expect(get("shoring").find(c=>c.row.id==="e")?.state).toBe("priced");
});
