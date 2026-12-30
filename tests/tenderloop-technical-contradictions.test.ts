import {describe,it,expect} from "vitest";
import {analyzeTechnicalContradictions,TECHNICAL_DOCUMENT_LIMIT} from "../lib/tenders/technical-contradictions";
const doc=(id:string,title:string,content_excerpt:string,version:number|null=1)=>({id,title,content_excerpt,version,source_url:"https://example.test/doc"});
describe("technical discrepancy matrix",()=>{
 it("compares exact same identified element and parameter with two citations",()=>{
  const a=doc("a","Projekt.pdf","[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\n[Strona 3]\nRurociąg A1 – DN 100\nPrzyłącze A2 – DN 80");
  const b=doc("b","Przedmiar","Rurociąg A1 | DN: 80\nPrzyłącze A2 – DN 80");
  const r=analyzeTechnicalContradictions([a,b]);expect(r.differences).toBe(1);expect(r.agreements).toBe(1);
  expect(r.rows[0].evidence[0]).toMatchObject({quote:"Rurociąg A1 – DN 100",page:3,documentId:"a",value:"100"});
  expect(r.rows[0].evidence[1].page).toBeUndefined();
  for(const e of r.rows[0].evidence)expect((e.documentId==="a"?a:b).content_excerpt.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("does not conflate Łekno two connections, PN and DN, ranges or unspecified objects",()=>{
  expect(analyzeTechnicalContradictions([doc("a","PT","Przyłącze A1 – DN 100\nKształtka B1 – PN 10\nRura – DN 80\nOdcinek C1 – długość: 5-10 m"),doc("b","BOQ","Przyłącze A2 – DN 80\nKształtka B1 – DN 15\nRura – DN 100\nOdcinek C1 – długość: 6 m")]).rows).toEqual([]);
 });
 it("normalizes explicit compatible units without comparing quantity across different dimensions",()=>{
  const a=doc("a","PT","Płyta P1 – grubość: 20 cm\nPłyta P2 | powierzchnia: 5 m2\nPłyta P3 | ilość: 4 szt.");
  const b=doc("b","BOQ","Płyta P1 – grubość: 0,2 m\nPłyta P2 | powierzchnia: 5 m²\nPłyta P3 | ilość: 5 szt");
  expect(analyzeTechnicalContradictions([a,b])).toMatchObject({agreements:2,differences:1});
 });
 it("uses only unique latest revisions and avoids asserting a conflict from ambiguous values in one file",()=>{
  const a=doc("a","PT","Rura A1 – DN 100",1),newer=doc("c","PT","Rura A1 – DN 80",2),b=doc("b","BOQ","Rura A1 – DN 80");
  expect(analyzeTechnicalContradictions([a,newer,b])).toMatchObject({agreements:1,differences:0});
  expect(analyzeTechnicalContradictions([a,newer,doc("d","PT","Rura A1 – DN 100",2),b])).toMatchObject({ambiguousVersions:1,rows:[]});
  expect(analyzeTechnicalContradictions([doc("a","PT","Rura A1 – DN 100\nRura A1 – DN 80"),b])).toMatchObject({ambiguous:1,differences:0});
 });
 it("rejects uncertain version, unsafe link, generic range, and untrusted page marker",()=>{
  const a=doc("a","PT","[Strona 7]\nRura A1 – DN 100"),b=doc("b","BOQ","Rura A1 – DN 80");
  const x=analyzeTechnicalContradictions([{...a,source_url:"javascript:alert(1)"},b]);
  expect(x.rows[0].evidence[0]).toMatchObject({sourceUrl:null});expect(x.rows[0].evidence[0].page).toBeUndefined();
  expect(analyzeTechnicalContradictions([{...a,version:null},b]).rows).toEqual([]);
 });
 it("reports bounded coverage without silently claiming full analysis",()=>{
  const list=Array.from({length:TECHNICAL_DOCUMENT_LIMIT+1},(_,i)=>doc(String(i),"Doc "+i,""));
  expect(analyzeTechnicalContradictions(list)).toMatchObject({capped:true,missing:TECHNICAL_DOCUMENT_LIMIT});
 });
});

it("keeps selected native PDF pages and accurate quote offsets",()=>{
 const a=doc("a","Projekt.pdf","[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\nPDF strona 24 – Rura A1 – DN 110");
 const b=doc("b","Przedmiar.pdf","[Wyciąg z lokalnego pliku; SHA-256: "+"b".repeat(64)+"; test]\nPDF strona 30 – Rura A1 – DN 100");
 const r=analyzeTechnicalContradictions([a,b]);expect(r.differences).toBe(1);expect(r.rows[0].evidence.map(x=>x.page)).toEqual([24,30]);
 for(const e of r.rows[0].evidence)expect((e.documentId==="a"?a:b).content_excerpt.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
});
