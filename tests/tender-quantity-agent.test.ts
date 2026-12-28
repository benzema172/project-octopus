import {describe,it,expect} from "vitest";
import {reviewEstimateQuantities,quantityUnit} from "../lib/tenders/quantity-agent";
import type {EstimateRow} from "../lib/tenders/estimates";
const doc=(id:string,title:string,content_excerpt:string,version=1)=>({id,title,content_excerpt,version,source_url:"https://example.test/"+id});
const row=(id:string,label:string,quantity:number,unit:string,extra:Partial<EstimateRow>={}):EstimateRow=>({id,label,quantity,unit,source:"boq",applies_to:["full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,...extra});
describe("source quantity checks",()=>{
 it("compares compatible measurement, flags dimension mismatch and exact evidence, without changing estimate",()=>{
 const docs=[doc("p","Projekt sanitarny","Montaż kanału PVC DN200 – 327,80 m\nMontaż przyłączy PVC DN160 – 69,10 m\nZasypka wykopów | ilość: 1 500,00 m³\nPomiary trasy | 0,35 km\nZasuwy DN80 | 2 szt.")];
 const rows=[row("a","Montaż kanału PVC DN200",300,"m"),row("b","Montaż przyłączy PVC DN160",69.1,"m"),row("c","Zasypka wykopów",1500,"m2"),row("d","Pomiary trasy",350,"mb"),row("e","Zasuwy DN80",2,"kpl.")];
 const before=JSON.stringify({docs,rows}),r=reviewEstimateQuantities(docs,rows),get=(id:string)=>r.results.find(x=>x.row.id===id)!;
 expect(get("a").state).toBe("quantity");expect(get("a").delta).toBeCloseTo(-27.8);expect(get("b").state).toBe("candidate");expect(get("c").state).toBe("unit");expect(get("d").state).toBe("candidate");expect(get("e").state).toBe("unit");
 for(const item of r.results)for(const e of item.evidence)expect(docs[0].content_excerpt.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 expect(JSON.stringify({docs,rows})).toBe(before);
 });
 it("does not match different material, DN/OD, area, price, historic source or non-FULL row",()=>{
 const docs=[doc("old","Projekt","Montaż rurociągu DN100 – 100 m",1),doc("p","Projekt","Montaż rurociągu PE Ø110 – 349,8 m\nKostka brukowa – 8 cm\nPytanie nr 1:\nMontaż rurociągu DN100 – 200 m?",2),doc("n","Przedmiar","Usunięcie urobku – 12 000 zł\nMontaż rurociągu DN50 – 80,20 m")];
 const r=reviewEstimateQuantities(docs,[row("a","Montaż rurociągu żeliwnego DN100",349.8,"m"),row("b","Montaż rurociągu DN100",100,"m"),row("c","Montaż rurociągu DN50",80.2,"m",{applies_to:["boq"]}),row("d","Kostka brukowa",2,"m2")]);
 expect(r.results).toEqual([]);
 });
 it("shows conflicting source quantities or duplicate identical row labels as ambiguous; no summing",()=>{
 const docs=[doc("a","Projekt","Zasypka wykopów – 1 500 m³\nZasuwy DN80 – 2 szt"),doc("b","Przedmiar","Zasypka wykopów – 1300 m3\nZasuwy DN80 – 2 szt")];
 const r=reviewEstimateQuantities(docs,[row("a","Zasypka wykopów",1500,"m3"),row("b","Zasuwy DN80",2,"szt"),row("c","Zasuwy DN80",2,"szt")],{total:3,partial:true});
 expect(r.partial).toBe(true);expect(r.results).toHaveLength(3);expect(r.results.every(x=>x.state==="ambiguous"&&x.delta===null)).toBe(true);
 });
 it("preserves unit conversion but rejects thickness as quantity and no documents",()=>{
 expect(quantityUnit("cm")).toBeNull();expect(quantityUnit("m²")?.dimension).toBe("area");expect(quantityUnit("kpl")?.dimension).not.toBe(quantityUnit("szt")?.dimension);
 expect(reviewEstimateQuantities([],[]).results).toEqual([]);
 });
});
