import {expect,test} from "vitest";
import {reviewEstimateCompletion,fullAssemblyCandidates,addConfirmedToFull,exportConfirmedBaseSummary} from "../lib/tenders/estimate-completion";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const row=(id:string,source:EstimateRow["source"],patch:Partial<EstimateRow>={}):EstimateRow=>({id,label:"Praca "+id,unit:"m",quantity:2,source,applies_to:source==="added"?["full"]:[source,"full"],reference:"Poz. "+id,pricing_state:"confirmed",price_reference:"Potwierdzona oferta",material:100,labor_hours:1,equipment:10,transport:5,disposal:2,other:3,...patch});
const input=(rows:EstimateRow[]):EstimateInput=>({rows,labor_rate:30,overhead:20,profit:30,scope_checks:{},revision:1});
test("three comparable net costs use only direct components without markup",()=>{
 const data=input([row("1","boq"),row("2","design"),row("3","added")]);
 const r=reviewEstimateCompletion(data);expect(r.ready).toBe(true);
 expect(r.net.map(v=>v.direct)).toEqual([300,300,900]);expect(exportConfirmedBaseSummary(data)).toContain("Pełny zakres;900,00;30;1");
 expect(data.overhead).toBe(20);expect(data.profit).toBe(30);
});
test("no export for unconfirmed, missing sources, zero quantity or overlap",()=>{
 const base=[row("1","boq"),row("2","design")];
 for(const patch of [{pricing_state:"pending" as const},{price_reference:null},{quantity:0},{reference:null},{label:"Praca 1"}]){
   const data=input([base[0],{...base[1],...patch}]);expect(reviewEstimateCompletion(data).ready).toBe(false);expect(exportConfirmedBaseSummary(data)).toBeNull();
 }
});
test("explicit inclusion reuses the same row, preserves original costs, clears previous scope review",()=>{
 const data={...input([row("1","boq",{applies_to:["boq"]}),row("2","design")]),scope_checks:{haul:{state:"not_applicable" as const,note:"Reviewed"}}};
 expect(fullAssemblyCandidates(data).map(r=>r.id)).toEqual(["1"]);const changed=addConfirmedToFull(data,"1");
 expect(changed.rows).toHaveLength(2);expect(changed.rows[0]).toEqual({...data.rows[0],applies_to:["boq","full"],full_scope_note:null});expect(changed.scope_checks).toEqual({});expect(data.rows[0].applies_to).toEqual(["boq"]);
});
test("conflicting descriptions/reference, exclusions and pending rows are never proposed",()=>{
 const data=input([row("1","boq",{applies_to:["boq"]}),row("2","design",{label:"Praca 1"}),row("3","boq",{applies_to:["boq"],full_scope_note:"Zastąpiono"}),row("4","design",{applies_to:["design"],pricing_state:"pending"})]);
 expect(fullAssemblyCandidates(data)).toEqual([]);expect(addConfirmedToFull(data,"1")).toBe(data);
});
test("duplicate identifiers cannot be auto-proposed",()=>{
 const data=input([row("1","boq",{applies_to:["boq"]}),row("1","design",{label:"Inna praca",reference:"Inna poz."})]);
 expect(fullAssemblyCandidates(data)).toEqual([]);expect(exportConfirmedBaseSummary(data)).toBeNull();
});
