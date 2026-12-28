import {describe,it,expect} from "vitest";
import {priceBasisOf,reviewPriceCredibility} from "../lib/tenders/price-credibility";
import type {EstimateRow,EstimateLine} from "../lib/tenders/estimates";
const now=new Date("2026-12-28T12:00:00Z");
const row=(id:string,label:string,extra:Partial<EstimateRow>={}):EstimateRow=>({id,label,unit:"m³",quantity:20,source:"boq",applies_to:["full"],material:2,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,...extra});
const line=(r:EstimateRow,n:number):EstimateLine=>({row:r,unitCost:n/r.quantity,lineCost:n});
describe("price source declaration review",()=>{
 it("does not mistake explicit historic reference mentioning supplier quote for a verified current offer",()=>{
 expect(priceBasisOf("Lekno_Trzy_kompletne_kosztorysy.xlsx; 2026-12-21; ceny historyczne, nie aktualna oferta dostawcy.",now)).toMatchObject({basis:"historical",date:"2026-12-21",ageDays:7,old:false});
 expect(priceBasisOf("Stawka modelowa, do potwierdzenia, oferta dostawcy 20.12.2026",now).basis).toBe("estimate");
 expect(priceBasisOf("Oferta dostawcy 2026-12-21",now).basis).toBe("supplier_declared");
 expect(priceBasisOf("Ofertę dostawcy 2025-01-01",now)).toMatchObject({basis:"supplier_declared",old:true});
 });
 it("does not invent conflicting or impossible dates",()=>{
 expect(priceBasisOf("Oferta dostawcy 2026-12-21, 2026-12-22",now)).toMatchObject({date:null,ambiguous:true,ageDays:null});
 expect(priceBasisOf("2026-02-31",now)).toMatchObject({date:null,ageDays:null});
 expect(priceBasisOf("Oferta handlowa 2027-01-01",now)).toMatchObject({date:"2027-01-01",ageDays:null});
 expect(priceBasisOf("",now).basis).toBe("missing");
 });
 it("aggregates only valid FULL line subtotal once and prioritizes significant uncertain price basis",()=>{
 const a=row("a","Brama odbioru",{price_reference:"Stawka modelowa",quantity:1}),b=row("b","Materiał",{price_reference:"Ofertę dostawcy 2026-12-21"}),c=row("c","Pompa",{price_reference:"Archiwalny kosztorys 2026-12-21"}),d=row("d","Nowa praca",{pricing_state:"pending"}),e=row("e","Inny wariant",{applies_to:["boq"]});
 const rows=[a,b,c,d,e],priced=[line(a,290298.6),line(b,20),line(c,100),line(e,999)],before=JSON.stringify({rows,priced}),result=reviewPriceCredibility(rows,priced,now);
 expect(result.rows.map(x=>x.id)).toEqual(["a","c","d"]);expect(result.groups.find(x=>x.basis==="estimate")?.net).toBe(290298.6);expect(result.groups.reduce((s,x)=>s+x.net,0)).toBeCloseTo(290418.6);expect(result.totalRows).toBe(4);expect(result.partial).toBe(true);expect(JSON.stringify({rows,priced})).toBe(before);
 });
});
