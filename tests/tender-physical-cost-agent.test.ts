import {describe,it,expect} from "vitest";
import {reviewPhysicalCosts} from "../lib/tenders/physical-cost-agent";
import type {EstimateRow,EstimateLine} from "../lib/tenders/estimates";
const row=(id:string,label:string,extra:Partial<EstimateRow>={}):EstimateRow=>({id,label,unit:"m³",quantity:20,source:"boq",applies_to:["full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,...extra});
const line=(r:EstimateRow,n:number):EstimateLine=>({row:r,unitCost:n/r.quantity,lineCost:n});
describe("FULL physical cost evidence",()=>{
 it("shows actual component portions, not total row costs; distinct funds no duplicate and explicit estimates only",()=>{
 const a=row("a","Wykopy z wywozem na składowisko",{quantity:580,labor_hours:0.16,reference:"D058"}),b=row("b","Wywóz czystej ziemi",{transport:280,unit:"kurs",quantity:202}),c=row("c","Bramowa taryfa czystej ziemi",{disposal:60,unit:"t",quantity:4838.31,price_reference:"Stawka modelowa — do potwierdzenia"}),d=row("d","Najem pompy szlamowej",{equipment:200,unit:"doba",quantity:8}),e=row("e","Rury",{equipment:100,quantity:1,pricing_state:"pending"}),f=row("f","Maszyna",{equipment:50,applies_to:["boq"]});
 const rows=[a,b,c,d,e,f],priced=[line(a,2784),line(b,56560),line(c,290298.6),line(d,1600)],before=JSON.stringify({rows,priced});
 const r=reviewPhysicalCosts(rows,priced),find=(k:string)=>r.review.find(x=>x.key===k)!;
 expect(find("equipment").total).toBe(1600);expect(find("equipment").pending).toBe(1);expect(find("transport").total).toBe(56560);expect(find("disposal").total).toBe(290298.6);expect(find("disposal").items[0].basis).toBe("reference");expect(r.excavationClues.map(x=>x.id)).toEqual(["a"]);expect(r.groundwater.map(x=>x.id)).toEqual(["d"]);expect(r.partial).toBe(true);
 expect(JSON.stringify({rows,priced})).toBe(before);
 });
 it("does not sum duplicated IDs and does not invent a recipient or payment",()=>{
 const a=row("a","Transport",{transport:2}),b=row("a","Transport",{transport:3});
 const r=reviewPhysicalCosts([a,b],[line(a,40),line(b,60)]);expect(r.duplicates).toBe(1);expect(r.review.every(g=>g.total===0)).toBe(true);expect(r.partial).toBe(true);
 });
});
