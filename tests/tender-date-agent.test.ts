import {describe,it,expect} from "vitest";
import {recognizeTenderDates} from "../lib/tenders/date-agent";
import {detectDocumentFacts} from "../lib/tenders/document-required-facts";
import type {FactDocument} from "../lib/tenders/document-series";
const doc=(id:string,title:string,text:string,version=1,source="https://example.test/"+id):FactDocument=>({id,title,version,source_url:source,content_excerpt:text});
describe("source-bound deadline analysis",()=>{
 it("distinguishes actual dates, date precision and the current card",()=>{
  const text="Termin składania ofert: 05.01.2027 09:00\nTermin otwarcia ofert: 05.01.2027 09:15\nTermin zadawania pytań: 2 stycznia 2027 r.\nWizja lokalna odbędzie się w dniu 4 stycznia 2027 r. o godz. 8:30\nTermin związania ofertą: 10.02.2027\nWizja lokalna odbędzie się na wniosek wykonawcy.\nProsimy o zmianę terminu składania ofert na 20.01.2027 12:00";
  const a=recognizeTenderDates([doc("d","SWZ",text)],1,{offer_deadline:"2027-01-05T08:00:00Z",questions_deadline:"2027-01-02T10:00:00Z",site_visit_at:"2027-01-04T07:00:00Z"});
  expect(a.evidence).toHaveLength(5);expect(a.conflicts).toEqual([]);expect(a.evidence.find(e=>e.kind==="offer")).toMatchObject({comparison:"matches",value:{instant:"2027-01-05T08:00:00.000Z"}});
  expect(a.evidence.find(e=>e.kind==="opening")).toMatchObject({comparison:"not_comparable",value:{instant:"2027-01-05T08:15:00.000Z"}});
  expect(a.evidence.find(e=>e.kind==="questions")).toMatchObject({comparison:"same_day",value:{day:"2027-01-02",instant:null,precision:"day"}});
  expect(a.evidence.find(e=>e.kind==="visit")).toMatchObject({comparison:"differs",value:{instant:"2027-01-04T07:30:00.000Z"}});
  expect(a.evidence.find(e=>e.kind==="binding")?.value).toEqual({day:"2027-02-10",instant:null,precision:"day"});
  for(const e of a.evidence)expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("links explicit old/new dates without conflating historical SWZ, site visit and latest offer",()=>{
  const a=recognizeTenderDates([doc("v1","SWZ","Termin składania ofert: 01.01.2027 09:00",1),doc("v2","SWZ","Termin składania ofert: 05.01.2027 09:00",2),doc("change","Zmiana SWZ nr 2","Termin składania ofert\nPrzed zmianą: 05.01.2027 09:00\nPo zmianie: 12.01.2027 09:00\nTermin wizji lokalnej: 04.01.2027 08:30")],3,{offer_deadline:"2027-01-12T08:00:00Z"});
  expect(a.evidence.some(e=>e.documentId==="v1")).toBe(false);expect(a.conflicts).toEqual([]);
  expect(a.evidence.find(e=>e.documentId==="v2")).toMatchObject({superseded:true});
  expect(a.evidence.find(e=>e.documentId==="change"&&e.kind==="offer")).toMatchObject({comparison:"matches",before:{day:"2027-01-05"},value:{day:"2027-01-12"},superseded:false});expect(a.review.changes).toBe(1);expect(a.review.different).toBe(0);
 });
 it("reads exact adjoining label/value and flattened official old/new change",()=>{
  const text="8.1.) Termin składania ofert Przed zmianą: 2027-01-05 09:00 Po zmianie: 2027-01-12 09:00\nTermin otwarcia ofert:\n2027-01-12 09:15";
  const a=recognizeTenderDates([doc("d","Ogłoszenie o zmianie",text)],1,{offer_deadline:"2027-01-12T08:00:00Z"});
  expect(a.evidence).toHaveLength(2);expect(a.evidence.find(e=>e.kind==="offer")).toMatchObject({comparison:"matches",before:{day:"2027-01-05"}});
  expect(a.evidence.find(e=>e.kind==="opening")?.value.instant).toBe("2027-01-12T08:15:00.000Z");for(const e of a.evidence)expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("keeps an adjacent explicitly labelled hour with a date instead of reporting only the day",()=>{
  const text="Termin składania ofert: 05.01.2027\r\n  godz. 09:00\nTermin otwarcia ofert:\n05.01.2027\nGodzina: 09:15\nTermin związania ofertą: 10.02.2027\n\nGodz. 18:30\nPytanie nr 1:\nTermin wizji lokalnej: 04.01.2027\n godz. 08:30";
  const a=recognizeTenderDates([doc("d","SWZ",text)],1,{offer_deadline:"2027-01-05T08:00:00Z"});
  expect(a.evidence).toHaveLength(3);
  expect(a.evidence.find(e=>e.kind==="offer")).toMatchObject({comparison:"matches",value:{instant:"2027-01-05T08:00:00.000Z"}});
  expect(a.evidence.find(e=>e.kind==="opening")?.value.instant).toBe("2027-01-05T08:15:00.000Z");
  expect(a.evidence.find(e=>e.kind==="binding")?.value.precision).toBe("day");
  for(const e of a.evidence)expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("does not attach unlabelled, non-adjacent or impossible hours",()=>{
  const text="Termin składania ofert: 05.01.2027\n09:00\nTermin otwarcia ofert: 05.01.2027\n\nGodzina: 09:15\nTermin wizji lokalnej: 28.03.2027\ngodz. 02:30\nTermin zadawania pytań: 31.10.2027\ngodz. 02:30";
  const a=recognizeTenderDates([doc("d","SWZ",text)],1,{});
  expect(a.evidence.map(e=>e.kind)).toEqual(["offer","opening"]);
  expect(a.evidence.every(e=>e.value.precision==="day")).toBe(true);
  expect(a.coverage.partial).toBe(true);
 });
 it("does not choose a change branch, and keeps independent current source conflicts",()=>{
  const a=recognizeTenderDates([doc("one","SWZ 1","Termin składania ofert: 05.01.2027 09:00"),doc("two","Zmiana 1","Zmiana terminu składania ofert z 05.01.2027 09:00 na 12.01.2027 09:00"),doc("three","Zmiana 2","Zmiana terminu składania ofert z 05.01.2027 09:00 na 13.01.2027 09:00")],3,{});
  expect(a.evidence).toHaveLength(3);expect(a.evidence.every(e=>!e.superseded)).toBe(true);expect(a.conflicts).toEqual(["offer"]);
 });
 it("preserves uncertainty for cyclic changes, date precision and missing sources",()=>{
  const cyclic=recognizeTenderDates([doc("a","Zmiana 1","Zmiana terminu składania ofert z 05.01.2027 09:00 na 12.01.2027 09:00"),doc("b","Zmiana 2","Zmiana terminu składania ofert z 12.01.2027 09:00 na 05.01.2027 09:00")],2,{});
  expect(cyclic.conflicts).toEqual(["offer"]);expect(cyclic.evidence.every(e=>!e.superseded)).toBe(true);
  const a=recognizeTenderDates([doc("a","SWZ","Termin składania ofert: 05.01.2027 09:00"),doc("b","Zmiana","Zmiana terminu składania ofert z 05.01.2027 na 12.01.2027 09:00",1,"")],2,{});
  expect(a.conflicts).toEqual(["offer"]);expect(a.coverage.partial).toBe(true);expect(a.evidence.every(e=>!e.superseded)).toBe(true);
 });
 it("ignores dates proposed under a bidder's question, accepts a distinctly labelled answer",()=>{
  const text="Pytanie nr 1:\nTermin składania ofert: 05.01.2027 09:00\nTermin otwarcia ofert: 05.01.2027 09:15\nOdpowiedź nr 1: Termin składania ofert: 12.01.2027 09:00\nTermin otwarcia ofert: 12.01.2027 09:15";
  const docs=[doc("d","Wyjaśnienia SWZ",text)];
  const a=recognizeTenderDates(docs,1,{});expect(a.evidence).toHaveLength(2);expect(a.evidence.every(e=>e.value.day==="2027-01-12")).toBe(true);
  expect(a.evidence.find(e=>e.kind==="offer")?.quote).toContain("Odpowiedź nr 1:");
  expect(detectDocumentFacts(docs,1).candidates.some(c=>c.kind==="date")).toBe(false);
 });
 it("keeps standalone bidder and buyer headings separate",()=>{
  const text="Pytanie\nTermin składania ofert: 05.01.2027 09:00\nOdpowiedź\nTermin składania ofert: 12.01.2027 09:00\nPytania wykonawcy\nTermin otwarcia ofert: 05.01.2027 09:15\nOdpowiedzi zamawiającego\nTermin otwarcia ofert: 12.01.2027 09:15";
  const a=recognizeTenderDates([doc("d","Wyjaśnienia SWZ",text)],1,{});
  expect(a.evidence).toHaveLength(2);expect(a.evidence.every(e=>e.value.day==="2027-01-12")).toBe(true);
  for(const e of a.evidence)expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("rejects invalid date, ambiguous DST, fake requested change, and incomplete coverage",()=>{
  const a=recognizeTenderDates([doc("d","SWZ","Termin składania ofert: 31.02.2027 09:00\nTermin otwarcia ofert: 28.03.2027 02:30\nTermin wizji lokalnej: 31.10.2027 02:30\nTermin zadawania pytań: 05.01.2027?\nTermin związania ofertą: 25.01.2027"),doc("empty","Projekt","")],3,{});
  expect(a.evidence).toHaveLength(1);expect(a.evidence[0].kind).toBe("binding");expect(a.coverage.partial).toBe(true);
 });
});
