import {describe,it,expect} from "vitest";
import {recognizeTenderScope,scopeDocumentRole} from "../lib/tenders/scope-agent";
import type {FactDocument} from "../lib/tenders/document-required-facts";
const doc=(id:string,title:string,text:string,version=1,source="https://example.test/"+id):FactDocument=>({id,title,version,source_url:source,content_excerpt:text});
describe("multi-document local scope agent",()=>{
 it("selects explicit source roles rather than treating draft contract as a technical project",()=>{
  expect(scopeDocumentRole("Projekt umowy")).toBe("contract");
  expect(scopeDocumentRole("Projekt wykonawczy instalacji")).toBe("design");
  expect(scopeDocumentRole("Wyjaśnienia SWZ nr 2")).toBe("clarification");
  expect(scopeDocumentRole("Program funkcjonalno-użytkowy")).toBe("opz");
  expect(scopeDocumentRole("STWiORB kanalizacja")).toBe("specification");
  expect(scopeDocumentRole("03_Projekt_sanitarny.pdf")).toBe("design");
  expect(scopeDocumentRole("ST-4 sieć wodociągowa")).toBe("specification");
 });
 it("separates real work, BOQ, design delivery, reference conditions and exclusions with exact source evidence",()=>{
  const docs=[
   doc("old","SWZ","Budowa basenu pływackiego.",1),
   doc("new","SWZ","Przedmiot zamówienia obejmuje wykonanie sieci wodociągowej.\nWarunki udziału:\n1. Montaż instalacji wentylacyjnej w obiektach referencyjnych.\n\nNie przewiduje się montażu kanalizacji deszczowej.",2),
   doc("project","Projekt sanitarny","Demontaż istniejącego hydrantu naziemnego. Montaż hydrantów naziemnych DN80, zgodnie z projektem.\nDostawa pomp głębinowych.\nProjekt przebudowy wodociągu."),
   doc("boq","Przedmiar kanalizacji","1. KNR-2-01 10 szt. Studzienki kanalizacyjne"),
   doc("contract","Projekt umowy","Wykonawca wykona remont budynku zgodnie z przepisami."),
   doc("spec","STWiORB","Roboty budowlane należy wykonywać zgodnie z przepisami.")
  ];
  const result=recognizeTenderScope(docs,docs.length);
  expect(result.evidence.some(e=>e.documentId==="old")).toBe(false);
  expect(result.evidence.some(e=>e.documentId==="new"&&e.quote.includes("sieci wodociągowej")&&e.kind==="works")).toBe(true);
  expect(result.evidence.some(e=>e.quote.includes("wentylacyjnej")&&e.kind==="works")).toBe(false);
  expect(result.evidence.some(e=>e.quote.includes("kanalizacji deszczowej")&&e.kind==="restriction")).toBe(true);
  expect(result.evidence.some(e=>e.quote.includes("Demontaż istniejącego hydrantu")&&e.kind==="works")).toBe(true);
  expect(result.evidence.some(e=>e.quote.includes("Dostawa pomp")&&e.kind==="design_or_supply")).toBe(true);
  expect(result.evidence.some(e=>e.quote.includes("Projekt przebudowy wodociągu")&&e.kind==="design_or_supply")).toBe(true);
  expect(result.evidence.some(e=>e.documentId==="boq"&&e.kind==="boq")).toBe(true);
  expect(result.evidence.some(e=>["contract","spec"].includes(e.documentId)&&e.kind==="works")).toBe(false);
  for(const e of result.evidence){
   const d=docs.find(d=>d.id===e.documentId)!;
   expect(d.content_excerpt!.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
   expect(e.version).toBe(d.version);
  }
  expect(result.signals.some(s=>s.industry==="sanitary"&&s.review&&s.workSeries>=2)).toBe(true);
  expect(result.method).toBe("local_rules");
 });
 it("recognizes explicit OPZ headers even if the filename is generic, never guesses role from a body mention",()=>{
  const result=recognizeTenderScope([doc("a","Załącznik 01","Opis przedmiotu zamówienia\nMontaż hydrantu naziemnego."),doc("b","Załącznik 02","Dokument dodatkowy. Projekt określa zakres. Montaż hydrantu naziemnego.")],2);
  expect(result.evidence.some(e=>e.documentId==="a"&&e.kind==="works"&&e.role==="opz"&&e.roleBasis==="header")).toBe(true);
  expect(result.evidence.some(e=>e.documentId==="b"&&e.kind==="works")).toBe(false);
 });
 it("keeps ambiguous versions, missing excerpts and source limits explicitly partial",()=>{
  const result=recognizeTenderScope([doc("x","SWZ","Budowa szkoły."),doc("y","SWZ","Rozbudowa oczyszczalni."),doc("z","Projekt",""),doc("bad","Inne","Budowa drogi.",0)],8);
  expect(result.status).toBe("partial");expect(result.coverage.ambiguous).toBe(1);expect(result.coverage.invalid).toBe(1);
  expect(result.evidence).toEqual([]);expect(result.coverage.totalVersions).toBe(8);expect(result.coverage.reasons.length).toBeGreaterThan(1);
 });
 it("does not turn a clarification question or numbered qualification heading into positive work",()=>{
  const result=recognizeTenderScope([doc("a","Wyjaśnienia","Pytanie nr 1: Czy należy wykonać montaż instalacji wentylacyjnej?\nOdpowiedź: Odstępuje się od wykonania instalacji wentylacyjnej."),doc("b","SWZ","16. Warunki udziału w postępowaniu\n1. Montaż hydrantów naziemnych DN80.")],2);
  expect(result.evidence.some(e=>e.kind==="works")).toBe(false);expect(result.evidence.some(e=>e.kind==="restriction")).toBe(true);
 });
 it("retains real OCR page and exact offset but refuses an unsafe source URL",()=>{
  const head="[Wyciąg OCR: strona 12/20 (z PDF); SHA-256 PDF: "+"a".repeat(64)+"; PDFium i Tesseract lokalnie (pol+eng);\n";
  const d=doc("x","Projekt instalacji",head+"Montaż rozdzielnicy elektrycznej.",1,"javascript:alert(1)");
  const result=recognizeTenderScope([d],1),e=result.evidence.find(x=>x.kind==="works");
  expect(e?.page).toBe(12);expect(e?.sourceUrl).toBeNull();expect(e?.offset).toBe(head.length);
 });
 it("limits the work scan for a large set of saved document series",()=>{
  const docs=Array.from({length:75},(_,i)=>doc("large"+i,"Projekt sanitarny "+i,Array.from({length:150},(_,j)=>`Montaż hydrantu naziemnego DN80, obiekt ${i}-${j}. Wykonanie wykopu liniowego i wywozu urobku.`).join("\n")));
  const r=recognizeTenderScope(docs,150);
  expect(r.coverage.scannedQuotes).toBeLessThanOrEqual(2400);expect(r.evidence.length).toBeLessThanOrEqual(60);expect(r.coverage.partial).toBe(true);
 });
 it("bounds output while reserving evidence of restrictions and preserving counts",()=>{
  const docs=Array.from({length:24},(_,i)=>doc("p"+i,"Projekt instalacji "+i,Array.from({length:4},(_,j)=>`Montaż hydrantu naziemnego DN80, obiekt ${i}-${j}.`).join("\n")));
  docs.push(doc("q","Wyjaśnienia","Zamówienie nie obejmuje demontażu hydrantu naziemnego."));
  const result=recognizeTenderScope(docs,docs.length);
  expect(result.evidence.length).toBeLessThanOrEqual(60);expect(result.coverage.found).toBeGreaterThan(60);
  expect(result.coverage.partial).toBe(true);expect(result.evidence.some(e=>e.kind==="restriction")).toBe(true);expect(result.coverage.omitted).toBeGreaterThan(0);
 });
});
