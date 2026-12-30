import {describe,it,expect} from "vitest";
import {recognizeTenderAmounts} from "../lib/tenders/value-agent";
import {detectDocumentFacts} from "../lib/tenders/document-required-facts";
import type {FactDocument} from "../lib/tenders/document-series";
const doc=(id:string,title:string,text:string,version=1,source="https://example.test/"+id):FactDocument=>({id,title,version,source_url:source,content_excerpt:text});
describe("source-linked procurement amounts",()=>{
 it("distinguishes official estimate, buyer budget, plan, bid, award, deposit and threshold",()=>{
  const text="Szacunkowa wartość zamówienia netto: 1 250 000,00 PLN\nBudżet zamawiającego (brutto): 1 500 000,00 zł\nPlanowana wartość zamówienia netto: 1 100 000 PLN\nCena oferty: 1 400 000,00 zł brutto\nCena wybranej oferty: 1 390 000 zł brutto\nWadium: 15 000 PLN\nPróg unijny: 5 000 000 PLN\nWartość umowy: 1 390 000 PLN brutto";
  const a=recognizeTenderAmounts([doc("d","SWZ",text)],1,{value_pln:"1250000.00",value_basis:"net",value_kind:"official_estimate",value_source_url:"https://example.test/estimate",planned_value_pln:"1100000.00"});
  expect(a.evidence).toHaveLength(8);expect(a.review.matches).toBe(1);expect(a.review.other).toBe(5);expect(a.conflicts).toEqual([]);
  expect(a.evidence.find(e=>e.kind==="estimate")).toMatchObject({amount:1250000,basis:"net",comparison:"matches"});
  expect(a.evidence.find(e=>e.kind==="buyer_budget")).toMatchObject({amount:1500000,basis:"gross",comparison:"not_comparable"});
  expect(a.evidence.find(e=>e.kind==="plan")?.comparison).toBe("not_comparable");
  expect(a.evidence.find(e=>e.kind==="wadium")).toMatchObject({basis:null,comparison:"not_comparable"});
  for(const e of a.evidence)expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("does not sum parts, compare an unspecified lot to total, infer VAT or choose between distinct current values",()=>{
  const a=recognizeTenderAmounts([doc("a","SWZ","Część 1:\nWartość zamówienia netto: 500 000 PLN\nWartość części 2 netto: 250 000 PLN"),doc("b","Informacja","Całkowita wartość zamówienia netto: 750 000 PLN"),doc("c","Korekta","Całkowita wartość zamówienia netto: 800 000 PLN\nBudżet zamawiającego: 1 000 000 PLN")],3,{value_pln:750000,value_basis:"net",value_kind:"manual_verified"});
  expect(a.evidence.filter(e=>e.scope==="lot")).toHaveLength(2);expect(a.evidence.filter(e=>e.scope==="lot").every(e=>e.comparison==="not_comparable")).toBe(true);
  expect(a.conflicts).toEqual([{kind:"order_value",basis:"net"}]);expect(a.review.matches).toBe(1);expect(a.review.different).toBe(1);
  expect(a.evidence.find(e=>e.kind==="buyer_budget")).toMatchObject({basis:null,comparison:"not_comparable"});
 });
 it("compares a plan only with the same official edition and exact single position",()=>{
  const ref="2026/BZP 00001234/03/P",url="https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00001234%2F03%2FP";
  const a=recognizeTenderAmounts([doc("p","Plan","Pozycja w planie: 1.1.8\nOrientacyjna wartość zamówienia netto: 500 000 PLN",1,url)],1,{planned_value_pln:500000,planned_value_plan_ref:ref,planned_value_position:"1.1.8",planned_value_source_url:url});
  expect(a.evidence[0]).toMatchObject({kind:"plan",position:"1.1.8",comparison:"matches"});expect(a.stored.plan?.amount).toBe(500000);
  const mismatch=recognizeTenderAmounts([doc("p","Plan","Pozycja w planie: 1.1.9\nOrientacyjna wartość zamówienia netto: 500 000 PLN",1,url)],1,{planned_value_pln:500000,planned_value_plan_ref:ref,planned_value_position:"1.1.8",planned_value_source_url:url});
  expect(mismatch.evidence[0].comparison).toBe("not_comparable");
 });
 it("preserves exact adjacent label and payment amount without combining unrelated lines",()=>{
  const text="Kwota, jaką zamawiający zamierza przeznaczyć na sfinansowanie zamówienia (brutto):\n1 200 000,00 PLN\nWartość umowy:\nWadium: 15 000 PLN";
  const a=recognizeTenderAmounts([doc("d","Informacja",text)],1,{value_pln:1200000,value_basis:"gross",value_kind:"buyer_budget"});
  expect(a.evidence).toHaveLength(2);const b=a.evidence.find(e=>e.kind==="buyer_budget")!;expect(b).toMatchObject({amount:1200000,basis:"gross",comparison:"matches"});expect(text.slice(b.offset,b.offset+b.quote.length)).toBe(b.quote);expect(a.evidence.some(e=>e.kind==="contract")).toBe(false);
 });
 it("recognizes exact official original estimate field without guessing undisclosed VAT basis; rejects old value block",()=>{
  const text="Przed zmianą:\nWartość zamówienia netto: 900 000 PLN\nPo zmianie:\n4.1.5.) Wartość zamówienia: 1 000 000 PLN";
  const docs=[doc("d","Ogłoszenie",text,1,"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2026%2FBZP%2000001234%2F01")];
  const a=recognizeTenderAmounts(docs,1,{value_pln:1000000,value_basis:"net",value_kind:"official_estimate"});
  expect(a.evidence).toHaveLength(1);expect(a.evidence[0]).toMatchObject({kind:"estimate",amount:1000000,basis:null,comparison:"not_comparable"});
  expect(detectDocumentFacts(docs,1).candidates.some(c=>c.kind==="amount"&&c.amount===900000)).toBe(false);
 });
 it("ignores amounts under unpunctuated bidder headings",()=>{
  const a=recognizeTenderAmounts([doc("qa","Wyjaśnienia","Pytania wykonawcy\nBudżet zamawiającego brutto: 9 000 000 PLN\nOdpowiedź\nBudżet zamawiającego brutto: 1 500 000 PLN")],1,{});
  expect(a.evidence.map(e=>e.amount)).toEqual([1500000]);
 });
 it("rejects request amounts, invalid currency formats, obsolete version and missing source comparisons",()=>{
  const a=recognizeTenderAmounts([doc("old","SWZ","Szacunkowa wartość zamówienia netto: 999 999 PLN",1),doc("new","SWZ","Szacunkowa wartość zamówienia netto: 1.250,25 PLN\nBudżet zamawiającego: 1.250 PLN\nWadium: 15 000 EUR\nWartość zamówienia netto: 1,000 PLN\nWartość zamówienia (netto): 1234 PLN brutto",2),doc("qa","Wyjaśnienia","Pytanie nr 1:\nBudżet zamawiającego brutto: 9 000 000 PLN\nOdpowiedź: Budżet zamawiającego brutto: 1 500 000 PLN"),doc("nosrc","Notatka","Szacunkowa wartość zamówienia netto: 1250,25 PLN",1,"")],5,{value_pln:1250.25,value_basis:"net",value_kind:"official_estimate"});
  expect(a.evidence).toHaveLength(3);expect(a.evidence.some(e=>e.documentId==="old")).toBe(false);expect(a.evidence.find(e=>e.documentId==="qa")?.amount).toBe(1500000);expect(a.evidence.find(e=>e.documentId==="nosrc")?.comparison).toBe("not_comparable");expect(a.coverage.partial).toBe(true);
 });
});
