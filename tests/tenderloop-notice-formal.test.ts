import {describe,it,expect} from "vitest";
import {extractBzpFormalEvidence as extract,readNoticeFormalEvidence} from "../lib/tenders/notice-formal";
const prefix="SEKCJA IV 4.1.8.) Możliwe jest składanie ofert częściowych: Nie SEKCJA V 5.3.) Warunki udziału w postępowaniu: Tak 5.4.) Nazwa i opis warunków udziału w postępowaniu: Wykonawca wykaże doświadczenie i referencje z dwóch robót oraz uprawnienia kierownika budowy. 5.11.) Wykaz innych wymaganych oświadczeń lub dokumentów: Wymagana wizja lokalna przed złożeniem oferty. SEKCJA VI ";
const suffix="6.4.) Zamawiający wymaga wadium: Tak 6.4.1) Informacje dotyczące wadium: Zamawiający wymaga wniesienia wadium w wysokości: 12 500,00 zł. 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Tak";
describe("formal hints from official original BZP fields",()=>{
 it("extracts labelled requirements and an explicit, single whole-scope wadium amount",()=>{
  const result=extract(prefix+suffix);
  expect(result).toMatchObject({wadium:"yes",wadiumAmount:12500,participation:"yes",security:"yes",lots:"no",wadiumQuote:{field:"6.4.1"},visit:{field:"5.11",text:expect.stringContaining("wizja lokalna")}});
  expect(result?.qualifications[0].text).toContain("referencje");
  expect(readNoticeFormalEvidence(result)).toEqual(result);
 });
 it("fails closed on truncated text/oversize numbered fields and zero-valued alternatives",()=>{
  expect(extract(prefix+suffix.replace("6.5.)"," ".repeat(1)+"x".repeat(22000)+" 13 500 zł 6.5.)"))?.wadiumAmount).toBeNull();
  expect(extract(prefix+suffix+"x".repeat(512*1024))).toBeNull();
  expect(extract(prefix+suffix.replace("12 500,00 zł.","12 500,00 zł lub 0 zł."))?.wadiumAmount).toBeNull();
 });
 it("does not compute a total for lots or when scope is unknown",()=>{
  for(const p of [prefix.replace("ofert częściowych: Nie","ofert częściowych: Tak"),prefix.replace("4.1.8.) Możliwe jest składanie ofert częściowych: Nie","")]){
   expect(extract(p+suffix)).toMatchObject({wadium:"yes",wadiumAmount:null});
  }
 });
 it("rejects amounts in unrelated sections or conflicting/multiple amounts",()=>{
  expect(extract(prefix+suffix.replace("12 500,00 zł.","12 500,00 zł lub 14 000,00 zł."))?.wadiumAmount).toBeNull();
  expect(extract(prefix+suffix.replace("wadium w wysokości: 12 500,00 zł","kosztorys w wysokości: 12 500,00 zł"))?.wadiumAmount).toBeNull();
  expect(extract(prefix+"6.4.) Zamawiający wymaga wadium: Tak 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Tak 12 500 zł")?.wadiumAmount).toBeNull();
 });
 it("does not treat absence of a numbered label as a negative or extract body contact co-ordinates",()=>{
  expect(extract("Wadium 10 000 zł, wizja lokalna.")).toBeNull();
  expect(extract(prefix.replace("Wymagana wizja lokalna przed złożeniem oferty.","Wizja lokalna: termin po kontakcie email@example.test.")+suffix)?.visit).toBeNull();
  expect(extract(prefix+"6.4.) Zamawiający wymaga wadium: Nie 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Tak")).toMatchObject({wadium:"no",wadiumAmount:null});
  expect(extract(prefix+suffix.replace("wadium: Tak","wadium: Nie"))).toMatchObject({wadium:"unknown",wadiumAmount:null});
 });
 it("fails closed on duplicated formal field, validates read-time excerpts",()=>{
  expect(extract(prefix+suffix+" 6.4.) Zamawiający wymaga wadium: Nie")?.wadium).toBe("unknown");
  expect(readNoticeFormalEvidence({wadium:"yes",lots:"no",wadiumAmount:10000,wadiumQuote:{field:"6.4.1",text:"kontakt: a@b.pl",fragment:true}})?.wadiumAmount).toBeNull();
 });
});
it("only certifies a unique complete literal 6.4 negative without contradictory subfields",()=>{
 const no="6.4.) Zamawiający wymaga wniesienia wadium: Nie 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Tak";
 const result=extract(prefix+no);
 expect(result?.wadiumNoQuote).toBe("Zamawiający wymaga wniesienia wadium: Nie");
 expect(readNoticeFormalEvidence(result)?.wadiumNoQuote).toBe(result?.wadiumNoQuote);
 for(const ambiguous of [no.replace("Nie 6.5","Nie dotyczy 6.5"),no.replace("Nie 6.5","Nie, z wyjątkiem części 1. 6.5"),no.replace("Nie 6.5","Nie 6.4.1.) Informacje dotyczące wadium: 100 zł 6.5"),no+" 6.4.) Zamawiający wymaga wadium: Tak"]){
  expect(extract(prefix+ambiguous)?.wadiumNoQuote).toBeUndefined();
 }
 expect(readNoticeFormalEvidence({wadium:"no",wadiumAmount:null,wadiumQuote:null})?.wadiumNoQuote).toBeUndefined();
 expect(readNoticeFormalEvidence({...result,wadiumAmount:123})?.wadiumNoQuote).toBeUndefined();
 expect(readNoticeFormalEvidence({...result,wadiumNoQuote:"Nie"})?.wadiumNoQuote).toBeUndefined();
});

it("does not mistake suffixes of buyer address fields for numbered qualification fields",()=>{
 const buyer="1.5.3.) Kod pocztowy: 64-920 1.5.4.) Województwo: wielkopolskie 1.6.4.) Adres strony internetowej: https://example.test ";
 const actual=buyer+" SEKCJA IV 4.1.8.) Możliwe jest składanie ofert częściowych: Nie SEKCJA V 5.1.) Zamawiający przewiduje fakultatywne podstawy wykluczenia: Nie 5.3.) Warunki udziału w postępowaniu: Nie 5.5.) Zamawiający wymaga złożenia oświadczenia: Tak SEKCJA VI 6.4.) Zamawiający wymaga wadium: Nie 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Nie";
 expect(extract(actual)).toMatchObject({participation:"no",wadium:"no",security:"no",lots:"no"});
 expect(extract(buyer+prefix+suffix)).toMatchObject({participation:"yes",wadium:"yes",wadiumAmount:12500,security:"yes",lots:"no"});
 expect(extract(actual+" 5.3.) Warunki udziału w postępowaniu: Tak")?.participation).toBe("unknown");
 expect(extract(buyer+"6.4.) Zamawiający wymaga wadium: Nie")?.participation).toBe("unknown");
});
it("prefers decisive source clauses over generic negative conditions and never supplies a computed threshold",()=>{
 const text="1.5.3.) Kod pocztowy: 00-001 SEKCJA V 5.3.) Warunki udziału w postępowaniu: Tak 5.4.) Nazwa i opis warunków udziału w postępowaniu. Zamawiający nie stawia warunku uprawnień do prowadzenia działalności gospodarczej. "+("Treść dodatkowa w rozdziale. ".repeat(18))+" Warunki dotyczące zdolności technicznej lub zawodowej. Wykonawca wykonał co najmniej jedną robotę budowlaną obejmującą przebudowę toalet i ich dostosowanie do osób z niepełnosprawnościami, o łącznej wartości minimum 100 000,00 PLN brutto. Zamawiający nie dopuszcza możliwości sumowania wartości robót budowlanych wykonanych w ramach więcej niż jednej umowy. "+("Treść dodatkowa. ".repeat(38))+" Kierownik budowy: osoba posiadająca uprawnienia budowlane do kierowania robotami budowlanymi w specjalności konstrukcyjno-budowlanej i przy obiekcie wpisanym do rejestru zabytków. 6.4.) Zamawiający wymaga wadium: Nie";
 const r=extract(text)!;
 expect(r.qualifications[0].text).toContain("przebudowę toalet");expect(r.qualifications[0].text).toContain("100 000,00 PLN brutto");
 expect(r.qualifications[1].text).toContain("Kierownik budowy");expect(r.qualifications[1].text).toContain("rejestru zabytków");
 expect(r.qualifications[2].text).toContain("nie dopuszcza możliwości sumowania");
 expect(r.qualifications.every(q=>q.field==="5.4"&&q.fragment&&q.text.length<=360&&text.replace(/\s+/gu," ").includes(q.text))).toBe(true);
 expect(r.wadiumAmount).toBeNull();expect(readNoticeFormalEvidence(r)).toEqual(r);
 expect(extract(text.replace("Warunki udziału w postępowaniu: Tak","Warunki udziału w postępowaniu: Nie"))?.qualifications).toEqual([]);
 const ambiguous=text+" 5.4.) Nazwa i opis warunków udziału w postępowaniu. Wartość minimum 200 000 PLN";
 expect(extract(ambiguous)?.qualifications).toEqual([]);
});
it("does not mistake an unrelated financial threshold for a construction experience quote",()=>{
 const text="5.3.) Warunki udziału w postępowaniu: Tak 5.4.) Nazwa i opis warunków udziału w postępowaniu. Wykonawca posiada środki finansowe o wartości minimum 200 000 PLN. "+("Inne informacje o płynności finansowej. ".repeat(20))+" Wykonawca wykaże doświadczenie i referencje z wykonanych robót. 6.4.) Zamawiający wymaga wadium: Nie";
 expect(extract(text)?.qualifications[0].text).toContain("referencje");expect(extract(text)?.qualifications[0].text).not.toContain("200 000 PLN");
});

it("does not mistake an incomplete or qualified answer for a definite yes or no",()=>{
 const text="4.1.8.) Możliwe jest składanie ofert częściowych: Nie, z wyjątkiem części 2. SEKCJA V 5.3.) Warunki udziału w postępowaniu: Nie ustalono 5.4.) Nazwa i opis warunków udziału w postępowaniu: Wykonawca wykaże referencje z wykonanych robót. SEKCJA VI 6.4.) Zamawiający wymaga wadium: Także w przypadku wskazanym w SWZ 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Tak";
 const result=extract(text)!;
 expect(result).toMatchObject({lots:"unknown",participation:"unknown",wadium:"unknown",security:"yes",wadiumAmount:null});
 expect(result.qualifications.some(q=>q.text.includes("referencje"))).toBe(true);
 expect(readNoticeFormalEvidence(result)).toEqual(result);
});
it("does not display no wadium when the same original contains a contradictory wadium field",()=>{
 const text="4.1.8.) Możliwe jest składanie ofert częściowych: Nie 6.4.) Zamawiający wymaga wadium: Nie 6.4.1.) Informacje dotyczące wadium: Wadium w wysokości 12 500 zł. 6.5.) Zamawiający wymaga zabezpieczenia należytego wykonania umowy: Tak";
 const r=extract(text)!;
 expect(r).toMatchObject({wadium:"unknown",wadiumAmount:null,security:"yes",lots:"no"});
 expect(r.wadiumNoQuote).toBeUndefined();
 expect(readNoticeFormalEvidence(r)).toEqual(r);
});
