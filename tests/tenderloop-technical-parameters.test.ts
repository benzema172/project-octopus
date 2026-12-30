import {describe,it,expect} from "vitest";
import {analyzeTechnicalParameters} from "../lib/tenders/technical-parameters";
const doc=(id:string,title:string,content_excerpt:string,version:number|null=1)=>({id,title,content_excerpt,version,source_url:"https://example.test/doc"});
describe("technical parameter dictionary",()=>{
 it("extracts compatible pump units, pipe material and nominal classes separately",()=>{
  const a=doc("a","Projekt.pdf","[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\n[Strona 3]\nPompa P-1 – Q 2 l/s; H 15 m; P1 1 kW; P2 750 W\nRura A1 | DN 110; PN 10; SDR 17; materiał PE100; ciśnienie robocze 0,8 MPa");
  const b=doc("b","STWiOR","Pompa P-1 – Q 7,2 m³/h; H 12 m; P2 0,75 kW\nRura A1 – PN 16; materiał PE 100; ciśnienie robocze 8 bar");
  const r=analyzeTechnicalParameters([a,b]);
  expect(r.rows.find(x=>x.parameter==="flow")).toMatchObject({state:"agreement",evidence:[{canonical:7.2},{canonical:7.2}]});
  expect(r.rows.find(x=>x.parameter==="head")?.state).toBe("difference");
  expect(r.rows.find(x=>x.parameter==="pn")?.state).toBe("difference");
  expect(r.rows.find(x=>x.parameter==="workingPressure")?.state).toBe("agreement");
  expect(r.rows.find(x=>x.parameter==="material")?.state).toBe("agreement");
  expect(r.rows.find(x=>x.parameter==="p1")?.state).toBe("single");
  expect(r.rows.find(x=>x.parameter==="p2")?.state).toBe("agreement");
  for(const row of r.rows)for(const e of row.evidence){expect((e.documentId==="a"?a:b).content_excerpt.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);expect(e.page).toBe(e.documentId==="a"?3:undefined);}
 });
 it("does not compare different equipment, generic IDs, altitude or nominal and working pressure",()=>{
  const r=analyzeTechnicalParameters([doc("a","P","Rura PE100 – DN 110\nPompa P1 – wysokość 30 m\nZawór Z1 – PN 10\nKabel K1 – U 0,4 kV; I 16 A; przekrój 2,5 mm²"),doc("b","B","Rura PE100 – DN 80\nZawór Z2 – PN 16\nKabel K1 – U 400 V; I 16000 mA; przekrój 2,5 mm2\nRura A1 – PN 10 bar")]);
  expect(r.rows.filter(x=>x.subject==="Rura PE100")).toHaveLength(2);
  expect(r.rows.filter(x=>x.subject==="Rura PE100").every(x=>x.state==="review")).toBe(true);
  expect(r.rows.some(x=>x.parameter==="head")).toBe(false);
  expect(r.rows.filter(x=>x.subject==="Kabel K1").every(x=>x.state==="agreement")).toBe(true);
  expect(r.rows.find(x=>x.subject==="Rura A1")?.state).toBe("review");
 });
 it("recognizes incomplete ranges, extra unmatched comma values, uppercase wrong units and conflict inside same source",()=>{
  const r=analyzeTechnicalParameters([doc("a","P","Pompa P1 – Q 2-4 l/s; H 15\nRura A1 – DN 100, 80\nKabel K1 – I 1 MA\nZawór Z1 – DN 80\nZawór Z1 – DN 100"),doc("b","B","Pompa P1 – Q 2 l/s; H 15 m\nRura A1 – DN 100\nZawór Z1 – DN 100")]);
  expect(r.rows.every(x=>x.state==="review")).toBe(true);
  expect(r.rows.find(x=>x.parameter==="flow")?.evidence.some(e=>e.canonical===null)).toBe(true);
 });
 it("skips prior and ambiguous versions, duplicate records, false page numbers and unsafe links",()=>{
  const a=doc("a","Projekt","[Strona 7]\nPompa P1 – H 10 m",1),b=doc("b","Projekt","[Strona 7]\nPompa P1 – H 12 m",2);
  let r=analyzeTechnicalParameters([a,{...b,source_url:"javascript:alert(1)"}]);
  expect(r.rows[0].evidence[0]).toMatchObject({canonical:12,sourceUrl:null});expect(r.rows[0].evidence[0].page).toBeUndefined();
  r=analyzeTechnicalParameters([a,b,doc("c","Projekt","Pompa P1 – H 14 m",2)]);expect(r.rows).toHaveLength(0);expect(r.ambiguousVersions).toBe(1);
  expect(analyzeTechnicalParameters([a,b,{...b,title:"Inny"}]).rows).toHaveLength(0);
 });
 it("preserves partial coverage and does not read a severed line",()=>{
  const docs=Array.from({length:61},(_,i)=>doc(String(i),"Doc "+i,"Rura A1 – DN 110"));
  const r=analyzeTechnicalParameters(docs);expect(r.capped).toBe(true);expect(r.rows[0].state).toBe("review");
  const long=doc("z","Test","x".repeat(15990)+"\nRura A1 – DN 110");
  expect(analyzeTechnicalParameters([long])).toMatchObject({rows:[],truncated:1});
 });
});

it("uses the same selected physical page and exact row offset as document search",()=>{
 const a=doc("a","Projekt.pdf","[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\nPDF strona 24 – Rura A1 – DN 110\nPDF strona 30 – Rura A2 – PN 16");
 const r=analyzeTechnicalParameters([a]);expect(r.extracted).toBe(2);
 for(const row of r.rows)for(const e of row.evidence){expect(e.page).toBe(e.subject==="Rura A1"?24:30);expect(a.content_excerpt.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);}
});
