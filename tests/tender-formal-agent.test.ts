import {describe,it,expect} from "vitest";
import {recognizeTenderFormal} from "../lib/tenders/formal-agent";
import type {FactDocument} from "../lib/tenders/document-series";
const doc=(id:string,title:string,text:string,version=1,source="https://example.test/"+id):FactDocument=>({id,title,version,source_url:source,content_excerpt:text});
describe("source-linked formal evidence",()=>{
 it("preserves separate exact reference clauses, workforce, deposit, security, OC, proofs and visit",()=>{
  const text="Warunki udziału w postępowaniu:\nWykonawca musi wykazać wykonanie co najmniej jednej roboty drogowej o wartości 500 000 zł netto.\nWykonawca musi wykazać doświadczenie w budowie obiektu za minimum 1 500 000 zł brutto.\nWymagany kierownik robót sanitarnych z uprawnieniami budowlanymi.\nWykonawca musi posiadać ubezpieczenie OC.\nWadium: 15 000 PLN\nZabezpieczenie należytego wykonania umowy: 5% ceny brutto.\nNależy złożyć JEDZ.\nWizja lokalna jest obowiązkowa.";
  const result=recognizeTenderFormal([doc("a","SWZ",text)],1);
  expect(result.evidence.map(e=>e.kind)).toEqual(expect.arrayContaining(["references","personnel","permissions","insurance","wadium","security","proofs","visit"]));
  expect(result.evidence.filter(e=>e.kind==="references")).toHaveLength(2);expect(result.opposed).toEqual([]);
  for(const e of result.evidence){expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);expect(e.version).toBe(1);expect(e.sourceUrl).toBe("https://example.test/a");}
 });
 it("does not flatten opposing deposit or visit clauses or override with guessed revision precedence",()=>{
  const result=recognizeTenderFormal([doc("a","SWZ","Wadium: 15 000 PLN\nWizja lokalna jest obowiązkowa."),doc("b","Wyjaśnienia","Odpowiedź nr 2: Zamawiający nie wymaga wadium.\nOdpowiedź nr 3: Nie ma obowiązku wizji lokalnej.")],2);
  expect(result.opposed).toEqual(["wadium","visit"]); expect(result.evidence.map(e=>e.requirement)).toEqual(expect.arrayContaining(["required","not_required"]));
 });
 it("handles official explicit yes/no, does not interpret zero as no deposit",()=>{
  const result=recognizeTenderFormal([doc("a","Ogłoszenie","6.4.) Zamawiający wymaga wadium: Nie\nWadium: 0 PLN\n6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Tak")],1);
  expect(result.evidence).toMatchObject([{kind:"wadium",requirement:"not_required"},{kind:"security",requirement:"required"}]);
 });
 it("ignores questions, historical text, obsolete revision, generic technical text, payment details",()=>{
  const result=recognizeTenderFormal([doc("old","SWZ","Wadium: 99 000 PLN"),doc("current","SWZ","Przed zmianą:\nWadium: 88 000 PLN\nPo zmianie:\nWadium: 15 000 PLN\nWadium należy wpłacić na numer rachunku 12 1111 2222 3333 4444 5555 6666.\nZwrot wadium następuje w terminie 7 dni.",2),doc("qa","Wyjaśnienia","Pytanie nr 1:\nWadium: 77 000 PLN\nOdpowiedź: Zamawiający wymaga wadium."),doc("technical","Projekt budowlany","Kierownik budowy musi sprawdzić wymiary.")],4);
  expect(result.evidence).toHaveLength(2);expect(result.evidence.every(e=>["current","qa"].includes(e.documentId))).toBe(true);
 });
 it("retains mixed requirement without assigning negation and contract clauses as review only",()=>{
  const result=recognizeTenderFormal([doc("a","SWZ","Nie wymaga się wadium, ale obowiązkowe jest ubezpieczenie OC."),doc("b","Projekt umowy","Kierownik budowy musi posiadać uprawnienia budowlane.\nZabezpieczenie należytego wykonania umowy: 5%.")],2);
  expect(result.evidence.length).toBeGreaterThanOrEqual(4);expect(result.evidence.every(e=>e.requirement==="review")).toBe(true);
 });
 it("returns exact page only with grounded marker and truthfully partial for missing text, tied revisions or unknown coverage",()=>{
  const text="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; PDF]\n[Strona 2]\nWadium: 15 000 PLN";
  const result=recognizeTenderFormal([doc("a","SWZ.pdf",text),doc("b","Inny dokument",""),doc("c","Ogłoszenie","Wadium: 123 PLN"),doc("d","Ogłoszenie","Wadium: 321 PLN")],5);
  expect(result.evidence).toMatchObject([{documentId:"a",page:2}]);expect(result.coverage.partial).toBe(true);expect(result.coverage.reasons).toContain("Nieprawidłowe lub równorzędne wersje serii.");
 });
 it("keeps unknown/absent requirement distinct from no obligation",()=>{
  const result=recognizeTenderFormal([doc("a","Projekt budowlany","Kierownik budowy musi sprawdzić wymiary.")],1);
  expect(result.evidence).toEqual([]);expect(result.coverage.partial).toBe(true);
 });
});

it("cites physical pages of selected native extracts even when a long requirement spans chunks",()=>{
 const long=("Wykonawca musi wykazać doświadczenie i należyte wykonanie prac. "+("Dodatkowe wymagania opisują warunki realizacji. ".repeat(7))).trim();
 const text="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; odczyt natywny]\nPDF strona 24 – Warunki udziału\n"+long+"\nPDF strona 25 – Personel\nwymagane uprawnienia: posiada uprawnienia do kierowania robotami budowlanymi.\nPDF strona 30 – Wadium\nWadium: 15 000 PLN";
 const result=recognizeTenderFormal([doc("x","SWZ.pdf",text)],1);
 expect(result.evidence.map(e=>[e.kind,e.page])).toEqual([["references",24],["permissions",25],["wadium",30]]);
 for(const e of result.evidence)expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
});

it("preserves structured role, count and specialty as one exact citation without assuming a total",()=>{
 const role=(n:number,specialty:string)=>"B."+n+". Osoba do kierowania robotami elektrycznymi, dla Zadania Nr "+n+" (kierownik robót)\nwymagana liczba osób: 1 osoba\nwymagane uprawnienia: posiada uprawnienia do kierowania robotami budowlanymi w zakresie: "+specialty+".";
 const first=role(1,"instalacje elektryczne"),second=role(2,"sieci sanitarne");
 const combination="Zamawiający dopuszcza łączenie funkcji (wykonywanie zamówienia) przez osoby posiadające uprawnienia różnych specjalności.";
 const text="[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; odczyt natywny]\nPDF strona 25 – Personel\n"+first+"\n"+second+"\n"+combination;
 const result=recognizeTenderFormal([doc("a","SWZ.pdf",text)],1);
 const staff=result.evidence.filter(e=>e.kind==="personnel");
 expect(staff.map(e=>[e.requirement,e.page,e.quote])).toEqual([["required",25,first],["required",25,second],["review",25,combination]]);
 for(const e of staff)expect(text.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 for(const invalid of [first.replace("1 osoba","0 osób"),first.replace("wymagana liczba","zalecana liczba"),first.replace("\nwymagane uprawnienia","\nInna sekcja\nwymagane uprawnienia"),"Pytanie nr 1:\n"+first,"Przed zmianą:\n"+first,first.replace("\nwymagana liczba","\n\nwymagana liczba")]){
  expect(recognizeTenderFormal([doc("x","SWZ.pdf",invalid)],1).evidence.some(e=>e.kind==="personnel"&&e.requirement==="required")).toBe(false);
 }
 expect(recognizeTenderFormal([doc("x","Projekt budowlany",first)],1).evidence).toEqual([]);
});
