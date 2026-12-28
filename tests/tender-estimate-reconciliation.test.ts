import {expect,test} from "vitest";
import {reconcileEstimateVariants} from "../lib/tenders/estimate-reconciliation";
import {fullAssemblyCandidates,reviewEstimateCompletion} from "../lib/tenders/estimate-completion";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const row=(id:string,label:string,source:EstimateRow["source"],quantity:number,unit:string,applies_to:string[]=source==="added"?["full"]:[source],reference="Poz. "+id):EstimateRow=>({id,label,source,quantity,unit,applies_to,reference,pricing_state:"confirmed",price_reference:"Potwierdzona oferta",material:100,labor_hours:1,equipment:10,transport:5,disposal:2,other:3});
const data=(rows:EstimateRow[]):EstimateInput=>({rows,labor_rate:30,overhead:20,profit:30,scope_checks:{},revision:1});

test("shows separate baseline coverage and exact label quantity differences without altering estimates",()=>{
 const input=data([row("b","Pomiary trasy kanalizacji","boq",0.3,"km"),row("d","Pomiary trasy kanalizacji","design",397,"m",["design","full"]),row("a","Odwodnienie","added",2,"doba")]);
 const before=JSON.stringify(input),r=reconcileEstimateVariants(input);
 expect(r.coverage).toEqual([{source:"boq",rows:1,linked:0,noted:0,unresolved:1},{source:"design",rows:1,linked:1,noted:0,unresolved:0}]);
 expect(r.fullRows).toBe(2);expect(r.additions).toBe(1);expect(r.rows[0].hints[0]).toMatchObject({reason:"label",quantityState:"different",delta:97,unit:"m"});
 expect(fullAssemblyCandidates(input)).toEqual([]);expect(reviewEstimateCompletion(input).ready).toBe(false);expect(JSON.stringify(input)).toBe(before);
});
test("finds changed material and different labels but does not equate equal measurements",()=>{
 const b=row("b","Wodociąg żeliwny kielichowy DN100 z rozbiórkami i wykopem","boq",349.8,"m");
 const d=row("d","Wodociąg PE Ø110 PN10","design",349.8,"m",["design","full"]);
 // A specific shared object + matching measurement may be offered only as a review hint.
 const b2=row("b2","Kanał PVC DN200","boq",327.8,"m");
 const d2=row("d2","Kanał PVC-U DN200 SN8 lity","design",303.8,"m",["design","full"]);
 const x=row("x","Kabel oświetleniowy","added",349.8,"m");
 const r=reconcileEstimateVariants(data([b,d,b2,d2,x]));
 expect(r.rows.find(x=>x.row.id==="b")?.hints[0]).toMatchObject({row:{id:"d"},reason:"object_quantity",quantityState:"equal",specificationDifference:"żeliwo, dn100 ↔ pe, ø110, pn10"});
 expect(r.rows.find(x=>x.row.id==="b2")?.hints[0]).toMatchObject({row:{id:"d2"},reason:"terms",quantityState:"different"});
});
test("same source reference flags unlike units and exact normalized descriptions without assuming scope",()=>{
 const a=row("b","Próba szczelności","boq",2,"kpl",["boq"],"ST 12"), b=row("d","Próba szczelności wodociągu","design",3,"m",["design","full"],"ST 12");
 const r=reconcileEstimateVariants(data([a,b]));expect(r.rows[0].hints[0]).toMatchObject({reason:"reference",quantityState:"unit",delta:null});expect(r.unresolved).toBe(1);
});
test("documents notes separately; one matching term or equal numbers alone cannot match; only top three hints visible",()=>{
 const a=row("a","Studnia betonowa DN1000","boq",10,"szt"),b={...row("b","Wykop","boq",10,"m3"),full_scope_note:"Włączono w projekt."};
 const targets=Array.from({length:5},(_,i)=>row("d"+i,"Studnia betonowa DN1000 wariant "+i,"design",10,"szt.",["design","full"]));
 const r=reconcileEstimateVariants(data([a,b,...targets,row("x","Oprawa LED","design",10,"szt",["design","full"])]));
 expect(r.rows[0].hintCount).toBe(5);expect(r.rows[0].hints).toHaveLength(3);expect(r.rows[0].hints.every(h=>h.quantityState==="equal")).toBe(true);
 expect(r.rows[1]).toMatchObject({state:"noted",hintCount:0});expect(r.coverage[0]).toMatchObject({unresolved:1,noted:1});
});

test("shared auxiliary baseline rows are included once in the unresolved review, with coverage in both baselines",()=>{
 const a=row("x","Podsypka trasy wodociągu","added",34.4,"m³",["boq","design"]),b=row("p","Podsypka trasy wodociągu","design",34.4,"m3",["design","full"]);
 const r=reconcileEstimateVariants(data([a,b]));expect(r.unresolved).toBe(1);expect(r.rows).toHaveLength(1);expect(r.coverage.map(c=>c.unresolved)).toEqual([1,1]);expect(r.rows[0].hints[0].quantityState).toBe("equal");
});

test("similar action words cannot imply the same object",()=>{
 const a=row("h","Wymiana i regulacja hydrantów naziemnych","boq",3,"szt"),b=row("w","Wymiana i regulacja pionowa włazów","design",3,"szt",["design","full"]);
 expect(reconcileEstimateVariants(data([a,b])).rows[0].hintCount).toBe(0);
});
