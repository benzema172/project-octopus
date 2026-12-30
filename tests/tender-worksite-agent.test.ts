import {describe,it,expect} from "vitest";
import {parseWorksiteStatements} from "../lib/tenders/worksite-statements";
import {recognizeTenderWorksite} from "../lib/tenders/worksite-agent";
import {refineBzpNamedWorksite} from "../lib/tenders/bzp-worksite-context";
import type {FactDocument} from "../lib/tenders/document-series";
import {uniqueCommuneQualifiers,lookupRegistry} from "../lib/tenders/prng-registry";
import {extractBzpWorksite} from "../lib/tenders/scanner";
import type {WorksiteEvidence} from "../lib/tenders/worksite";
const doc=(id:string,title:string,text:string,version=1,source="https://example.test/"+id):FactDocument=>({id,title,version,source_url:source,content_excerpt:text});
const unknown:WorksiteEvidence={location_review_status:"missing",location_review_reason:"Brak miejsca."};
const buyer={name:"Gmina Poznań",city:"Poznań",province:"PL30"};
describe("worksite statements: source-bound, never buyer headquarters",()=>{
 it("extracts actual labels, not contact or reference addresses; retains exact source span",()=>{
  const text="Adres zamawiającego: Poznań, ul. Testowa 4\nMiejsce wykonania robót: Łekno, gmina Wągrowiec\nLokalizacja inwestycji: Wysoczka, działka nr 157, gm. Wysoka\nWarunki udziału:\n1. Miejsce wykonania robót: Piła\n\nAdres do korespondencji: Gniezno";
  const r=parseWorksiteStatements(text);
  expect(r.rows).toHaveLength(2);expect(r.rows.map(x=>x.kind)).toEqual(["explicit","explicit"]);
  expect(r.rows[0].value).toBe("Łekno, gmina Wągrowiec");
  for(const x of r.rows)expect(text.slice(x.offset,x.offset+x.quote.length)).toBe(x.quote);
 });
 it("reads a bounded literal worksite label and its next physical line, preserving the exact quote",()=>{
  const text=`Adres zamawiającego: Poznań
Miejsce wykonania robót:
Łekno, gmina Wągrowiec
Lokalizacja inwestycji:

Gniezno
Miejsce robót:
Adres do korespondencji: Piła
Warunki udziału:
1. Miejsce robót:
Poznań`;
  const parsed=parseWorksiteStatements(text);
  expect(parsed.rows).toHaveLength(1);
  expect(parsed.rows[0]).toMatchObject({kind:"explicit",value:"Łekno, gmina Wągrowiec"});
  expect(text.slice(parsed.rows[0].offset,parsed.rows[0].offset+parsed.rows[0].quote.length)).toBe(`Miejsce wykonania robót:
Łekno, gmina Wągrowiec`);
  const a=recognizeTenderWorksite([doc("d","SWZ",text)],1,{});
  expect(a.evidence).toHaveLength(1);
  expect(a.evidence[0].result).toMatchObject({status:"located",label:"Łekno"});
 });
 it("supports CRLF/indentation and does not cross a missing or placeholder value",()=>{
  const text="  Adres budowy:  \r\n    Łekno, gmina Wągrowiec  \r\nMiejsce robót:\r\nNie ustalono\r\nLokalizacja inwestycji:\r\nPDF strona 25";
  const parsed=parseWorksiteStatements(text);
  expect(parsed.rows).toHaveLength(1);
  expect(parsed.rows[0]).toMatchObject({kind:"explicit",value:"Łekno, gmina Wągrowiec",quote:"Adres budowy:  \r\n    Łekno, gmina Wągrowiec"});
  expect(text.slice(parsed.rows[0].offset,parsed.rows[0].offset+parsed.rows[0].quote.length)).toBe(parsed.rows[0].quote);
 });
 it("distinguishes actual narrative, parcel and area without treating municipal qualifier as broad area",()=>{
  const text="Roboty będą realizowane w miejscowości Wysoczka, działka nr 157, gm. Wysoka.\nDziałka nr 157, obręb Wysoczka\nMiejsce realizacji robót: teren gminy Wysoka\nLokalizacja inwestycji: Łekno, na terenie gminy Wągrowiec";
  const r=parseWorksiteStatements(text);
  expect(r.rows.map(x=>x.kind)).toEqual(["narrative","parcel","area","explicit"]);
  expect(r.rows[0].value).toContain("Wysoczka");
 });
});
describe("local registry worksite evidence agent",()=>{
 it("resolves real named place and compares same locality, not buyer address or precise site",()=>{
  const entries=[doc("d","SWZ","Adres zamawiającego: Poznań\nMiejsce wykonania robót: Łekno, gmina Wągrowiec"),doc("x","Projekt sanitarny","Inwestycja jest zlokalizowana w miejscowości Wysoczka, gm. Wysoka.")];
  const r=recognizeTenderWorksite(entries,2,{work_location:"Łekno",latitude:52.839,longitude:17.295,location_accuracy_km:5,location_review_source:"miejsce wskazane w ogłoszeniu + GUGiK PRNG, SIMC 0531909"});
  const lekno=r.evidence.find(e=>e.documentId==="d")!;
  expect(lekno.result.status).toBe("located");expect(lekno.result.label).toContain("Łekno");expect(lekno.result.accuracyKm).toBeGreaterThan(0.1);expect(lekno.comparison).toBe("same_locality");
  expect(r.evidence.some(e=>e.quote.includes("Adres zamawiającego"))).toBe(false);
  expect(r.evidence.some(e=>e.documentId==="x"&&e.result.status==="located"&&e.comparison==="other_locality")).toBe(true);
  for(const e of r.evidence)expect(entries.find(d=>d.id===e.documentId)!.content_excerpt!.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("keeps broad/ambiguous evidence unpinned; old versions and party addresses are rejected",()=>{
  const r=recognizeTenderWorksite([doc("old","SWZ","Miejsce robót: Poznań",1),doc("new","SWZ","Miejsce robót: teren gminy Wysoka",2),doc("contract","Projekt umowy","Siedziba zamawiającego: Poznań"),doc("x","Projekt","Miejsce robót: Nowa Wieś")],5,{});
  expect(r.status).toBe("partial");expect(r.evidence.some(e=>e.documentId==="old"||e.documentId==="contract")).toBe(false);
  expect(r.evidence.find(e=>e.documentId==="new")?.result).toMatchObject({status:"area",lat:null,lon:null});
  const ambiguous=r.evidence.find(e=>e.documentId==="x")!;expect(ambiguous.result.status).not.toBe("located");expect(ambiguous.result.lat).toBeNull();
 });
});
describe("official scope worksite refinement",()=>{
 it("resolves a nationally unique administrative commune pathway, not a buyer address",()=>{
  expect(uniqueCommuneQualifiers("Wągrowiec")).toMatchObject({province:"wielkopolskie",county:"wągrowiecki"});
  expect(lookupRegistry("Łekno",{commune:"Wągrowiec"}).outsideCollision).toBe(false);
  expect(lookupRegistry("Łekno",{commune:"Wągrowiec",county:"koszaliński"}).matching).toEqual([]);
  expect(uniqueCommuneQualifiers("Nowa Wieś")).toBeNull();
  expect(uniqueCommuneQualifiers("Bolesławiec")).toBeNull();
  expect(uniqueCommuneQualifiers("Dąbrowa")).toBeNull();
 });
 it("uses an explicitly labelled actual site in an official original even when base lacks any place",()=>{
  const r=refineBzpNamedWorksite("Roboty budowlane",["Miejsce wykonania robót: Łekno, gmina Wągrowiec"],[],unknown,buyer);
  expect(r.location_review_status).toBe("located");expect(r.work_location).toContain("Łekno");expect(r.location_review_source).toContain("oficjalnym opisie");
 });
 it("preserves actual HTML paragraph boundaries in BZP scope, not buyer or reference fields",()=>{
 const html="<h3>1.4.2.) Miejscowość: Poznań</h3><h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>Zakres obejmuje remont budynku.</p><p>Miejsce robót: Łekno, gmina Wągrowiec</p><p>Wymiana instalacji elektrycznej.</p><h3>4.2.6.) Główny kod CPV: 45000000-7</h3>";
 expect(extractBzpWorksite("Roboty budowlane",html,undefined,buyer)).toMatchObject({work_location:"Łekno",location_review_status:"located"});
 const reference=html.replace("<p>Miejsce robót: Łekno, gmina Wągrowiec</p>","<p>Warunki udziału:</p><p>Miejsce robót: Łekno, gmina Wągrowiec</p>");
 expect(extractBzpWorksite("Roboty budowlane",reference,undefined,buyer).location_review_status).not.toBe("located");
 });
 it("resolves split worksite labels in official scope HTML without reading buyer address",()=>{
  const html='<h3>1.4.2.) Miejscowość: Poznań</h3><h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>Miejsce wykonania robót:</p><p>Łekno, gmina Wągrowiec</p><h3>4.2.6.) Główny kod CPV: 45000000-7</h3>';
  expect(extractBzpWorksite("Roboty budowlane",html,undefined,buyer)).toMatchObject({work_location:"Łekno",location_review_status:"located"});
 });
 it("does not turn a single known lot into a confirmed whole-worksite pin",()=>{
  expect(refineBzpNamedWorksite("Roboty budowlane",["Miejsce robót: Łekno","Zakres części drugiej nie zawiera adresu."],[],unknown,buyer)).toEqual(unknown);
  const two=refineBzpNamedWorksite("Roboty budowlane",["Miejsce robót: Łekno, gmina Wągrowiec","Miejsce robót: Łekno, gmina Wągrowiec"],[],unknown,buyer);
  expect(two.location_review_status).toBe("area");expect(two.latitude).toBeUndefined();
 });
 it("does not silently replace a conflicting named location",()=>{
  const base={...unknown,location_review_status:"ambiguous" as const,work_location:"Piła"};
  const r=refineBzpNamedWorksite("Roboty budowlane",["Miejsce robót: Łekno, gmina Wągrowiec"],[],base,buyer);
  expect(r.location_review_status).toBe("ambiguous");expect(r.work_location).toBe("Piła");expect(r.latitude).toBeUndefined();
 });
 it("never overwrites a verified original worksite",()=>{
  const stored={...unknown,location_review_status:"located" as const,work_location:"Wągrowiec",latitude:52.8,longitude:17.2};
  expect(refineBzpNamedWorksite("Roboty budowlane",["Miejsce robót: Łekno"],[],stored,buyer)).toEqual(stored);
 });
});

describe("December 28 official BZP scope regressions",()=>{
 const html=(scope:string)=>`<h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>${scope}</p><h3>4.2.6.) Główny kod CPV: 45340000-2</h3>`;
 const fence="Wymiana ogrodzenia na boisku sportowym w Kiszkowie";
 const fenceScope='Zadanie obejmuje zakup i montaż ogrodzenia panelowego H=153 cm wraz z bramą na terenie klubu sportowego „Wełnianka” w Kiszkowie.';
 const kiszkowo={name:"GMINA KISZKOWO",city:"Kiszkowo",province:"PL30"};
 it("resolves the named facility at Kiszkowo only with corroborated local authority",()=>{
  const r=extractBzpWorksite(fence,html(fenceScope),undefined,kiszkowo);
  expect(r).toMatchObject({work_location:"Kiszkowo",location_review_status:"located",location_accuracy_km:5});
  expect(r.latitude).toBeGreaterThan(52);expect(r.latitude).toBeLessThan(53);
  expect(r.location_registry).toContain("SIMC");
  expect(extractBzpWorksite(fence,html(fenceScope),undefined,{...kiszkowo,city:"Poznań"}).location_review_status).not.toBe("located");
  expect(extractBzpWorksite("Wymiana ogrodzenia",html("Zakup i montaż ogrodzenia"),undefined,kiszkowo).location_review_status).not.toBe("located");
 });
 const title="Rozwój infrastruktury kultury w gminie Czerniejewo poprzez remont części wielofunkcyjnego budynku użyteczności publicznej";
 const czerniejewo={name:"GMINA CZERNIEJEWO",city:"Czerniejewo",province:"PL30"};
 it("keeps a named municipality as an area, without a fabricated city pin or address",()=>{
  const r=extractBzpWorksite(title,html(title+". Zakres obejmuje remont budynku."),undefined,czerniejewo);
  expect(r).toMatchObject({work_location:"gmina Czerniejewo, woj. wielkopolskie",location_review_status:"area"});
  expect(r.latitude).toBeUndefined();expect(r.locality_query).toBeUndefined();
  expect(extractBzpWorksite(title,html("Zakres obejmuje remont budynku."),undefined,czerniejewo)).not.toMatchObject({work_location:"gmina Czerniejewo, woj. wielkopolskie",location_review_status:"area"});
  expect(extractBzpWorksite(title,html(title+". Zakres obejmuje remont budynku."),undefined,{...czerniejewo,province:"PL04"})).not.toMatchObject({work_location:"gmina Czerniejewo, woj. wielkopolskie",location_review_status:"area"});
 });
});
