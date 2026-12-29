import {describe,it,expect} from "vitest";
import {extractBzpWorksite} from "../lib/tenders/scanner";
import {extractWorksite} from "../lib/tenders/worksite";
import {worksiteRanges} from "../lib/tenders/worksite-set";
import {defaults} from "../lib/tenders/policy";
const title = "„Budowa dróg metodą śladową (płyty betonowe) z podziałem na części”";
const buyer = {name:"GMINA NOWY TOMYŚL",city:"Nowy Tomyśl",province:"PL30"};
const appointment="Zamawiający rekomenduje Wykonawcom, przed złożeniem oferty, odbycie wizji lokalnej miejsca prowadzonych robót, po uprzednim umówieniu wizyty z przedstawicielem Wydziału Infrastruktury i Dróg Urzędu Miejskiego w Nowym Tomyślu pod numerem telefonu 61 44 26 641 w godzinach od 8:00 do 15:00.";
// Source: official BZP 2026/BZP 00616453/01, 23.12.2026. Headings and
// site-visit context transcribed from public notice PDF.
const one="1) Część 1 – Budowa drogi nr 376532P w Glinnie";
const two="Część 2 – Budowa drogi nr 376607P i 376606P w Paproci";
const body=(a=one,b=two,count=2)=>"<p>4.1.9.) Liczba części: "+count+"</p>"+[a,b].map(x=>"<p>4.2.2.) Krótki opis przedmiotu zamówienia</p><p>"+x+"</p><p>"+appointment+"</p><p>4.2.6.) Główny kod CPV: 45000000-7</p>").join("");
describe("official BZP 00616453/01 - road construction lots vs meeting office",()=>{
 it("extracts two road localities, not the municipal office",()=>{
   const actual=extractBzpWorksite(title,body(),undefined,buyer);
   expect(actual).toMatchObject({work_location:"Glinno, Paproci",location_review_status:"multi_site",worksite_set:{completeness:"partial",points:[expect.objectContaining({label:"Glinno, pow. nowotomyski",simc:"0591060",source:expect.stringContaining("376532P")})],unresolved:[expect.stringContaining("Paproci, gm. Nowy Tomyśl"),expect.stringContaining("Geometria odcinków")]}});
   expect(actual.latitude).toBeUndefined();
   expect(worksiteRanges(actual.worksite_set,defaults).worksite_range).toBe("unknown");
 });
 it("does not use appointment office as the site",()=>{
  expect(extractWorksite({title:"",scope:appointment}).latitude).toBeUndefined();
  expect(extractWorksite({title:"",scope:"Przedmiotem zamówienia jest remont budynku Urzędu Miejskiego w Nowym Tomyślu."})).toMatchObject({work_location:"Nowy Tomyśl",location_review_status:"located"});
 });
 it("does not claim complete geometry from a mismatched lot count or ambiguous qualifier",()=>{
  const mismatched=extractBzpWorksite(title,body(one,two,3),undefined,buyer);
  expect(mismatched.location_review_source).not.toBe("nagłówki części robót drogowych BZP");
  expect(mismatched.worksite_set?.points.some(p=>p.simc==="0971175")).not.toBe(true);
  const conflict=extractBzpWorksite(title,body(),undefined,{...buyer,province:"PL04"});
  expect(conflict.worksite_set?.points.some(p=>p.simc==="0591060")).not.toBe(true);
  const known=extractBzpWorksite(title,body(one,two.replace("Paproci","Paproć")),undefined,buyer);
  expect(known.worksite_set).toMatchObject({completeness:"partial",points:expect.arrayContaining([expect.objectContaining({simc:"0591060"}),expect.objectContaining({simc:"0591136"})]),unresolved:[expect.stringContaining("Geometria odcinków")]});
  expect(known.latitude).toBeUndefined();
 });
});
