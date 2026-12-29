import {describe,it,expect} from "vitest";
import {extractWorksite} from "../lib/tenders/worksite";
import {extractBzpWorksite} from "../lib/tenders/scanner";
import {lookupRegistry,registryCoverage,qualifiersFromNuts} from "../lib/tenders/prng-registry";
describe("documented worksite registry and evidence",()=>{
 it("tracks the dated national official registry and never selects a nearest name",()=>{
  expect(registryCoverage()).toMatchObject({nationalRows:101334,exportDate:"2026-12-22"});
  const result=extractWorksite({title:"Przebudowa wodociągu w Łeknie"});
  expect(result).toMatchObject({location_review_status:"ambiguous"});
  expect(result.latitude).toBeUndefined();
  expect(extractWorksite({title:"Przebudowa wodociągu w Łeknie, powiat wągrowiecki"})).toMatchObject({work_location:"Łekno",location_review_status:"located",location_registry:expect.stringContaining("SIMC")});
 });
 it("uses only actual NUTS performance region and distinguishes multiple sites",()=>{
  expect(qualifiersFromNuts(["PL911"])).toMatchObject({province:"mazowieckie",counties:["Warszawa"]});
  expect(extractWorksite({title:"Roboty budowlane",officialPlaces:["Warszawa"],worksiteNuts:["PL911"]})).toMatchObject({work_location:"Warszawa",location_review_status:"located"});
  expect(extractWorksite({title:"Roboty",officialPlaces:["Warszawa","Legionowo"],worksiteNuts:["PL911","PL912"]})).toMatchObject({location_review_status:"multi_site"});
  expect(extractWorksite({title:"Remont dróg na terenie powiatu wągrowieckiego"})).toMatchObject({location_review_status:"area"});
 });
 it("preserves complete locality names across mixed TED list punctuation",()=>{
  const result=extractWorksite({title:"Roboty",officialPlaces:["Biedrusko, Swarzędz. Sieradz, Jarocin", "Biedrusko, Swarzędz. Sieradz , Jarocin"],worksiteNuts:["PL418"]});
  expect(result.location_review_status).toBe("multi_site");
  expect(result.work_location).toContain("Swarzędz");
  expect(result.work_location).toContain("Sieradz");
  expect(result.worksite_set?.points.map(p=>p.simc)).toEqual(expect.arrayContaining(["0595329","0971502"]));
  expect(result.worksite_set?.completeness).toBe("partial");
  expect(result.latitude).toBeUndefined();
 });
 it("does not split official address abbreviations or infer a new site",()=>{
  const result=extractWorksite({title:"Roboty",officialPlaces:["Skoki, ul. Rogozińska 1"],worksiteNuts:["PL411"]});
  expect(result.location_review_status).not.toBe("multi_site");
  expect(result.work_location).not.toContain("Rogozińska,");
 });
 it("rejects buyer identity and generic capitalized words; reads actual scope",()=>{
  expect(extractBzpWorksite("Budowa garażu","1.4.2.) Miejscowość: Wągrowiec")).toMatchObject({location_review_status:"missing"});
  expect(extractBzpWorksite("Budowa garażu","1.4.2.) Miejscowość: Warszawa. 4.2.2.) Krótki opis przedmiotu zamówienia Budowa garażu w Gołańczy. 4.2.6.) Główny kod CPV: 45000000-7")).toMatchObject({location_review_status:"located",work_location:"Gołańcz"});
  expect(extractWorksite({title:"Dostosowanie szkoły w Modelu Dostępnej Szkoły",officialPlaces:["Białystok"],worksiteNuts:["PL841"]})).toMatchObject({location_review_status:"located",work_location:"Białystok"});
 });
 it("reads separate actual BZP lot locations without one misleading pin",()=>{
  const text="4.2.2.) Krótki opis przedmiotu zamówienia: Modernizacja hotelu w Zielonce. 4.2.6.) Główny kod CPV: 45000000-7. 4.2.2.) Krótki opis przedmiotu zamówienia: Modernizacja lokalu mieszkalnego – Potasze ul. Sosnowa 2/2. 4.2.6.) Główny kod CPV: 45000000-7.";
  expect(extractBzpWorksite("Modernizacja hotelu w Zielonce",text)).toMatchObject({location_review_status:"multi_site",work_location:"Zielonka, Potasze"});
 });
 it("resolves climate-landscaping works from an actual cadastral TERC code",()=>{
  const result=extractWorksite({title:"Zapobieganie zmianom klimatycznym w Kiszkowie poprzez zagospodarowanie terenów zielonych",scope:"Zagospodarowanie terenów zielonych przy ul. Pobiedziskiej, obręb Kiszkowo - 300304_2.0009."});
  expect(result).toMatchObject({work_location:"Kiszkowo",location_review_status:"located"});
 });
 it("does not mistake the geodesy authority for a building address",()=>{
  const result=extractWorksite({title:"Termomodernizacja obiektu użyteczności publicznej Gilów 49",scope:"Renowacja budynków w Powiecie Dzierżoniowskim. Wykonanie dokumentacji ze zgłoszeniem do zasobu geodezyjnego w Dzierżoniowie."});
  expect(result.work_location).toBe("Gilów");expect(result.latitude).toBeUndefined();
 });
 it("keeps qualified city and same-name omitted collisions explicit",()=>{
  expect(lookupRegistry("Łekno").outsideCollision).toBe(true);
  expect(extractWorksite({title:"Roboty",officialPlaces:["miasto Poznań"]})).toMatchObject({location_review_status:"located",work_location:"Poznań",location_accuracy_km:10});
 });
});

describe("full national names and linear works",()=>{
 it("retains the explicit full name of a locality outside the compact coordinate index",()=>{
  const result=extractWorksite({title:"Remont oczyszczalni ścieków w miejscowości Lipnica Wielka w roku 2027"});
  expect(result.work_location).toBe("Lipnica Wielka");
  expect(result.latitude).toBeUndefined();
  expect(["pending","ambiguous"]).toContain(result.location_review_status);
 });
 it("does not put a single point on a named road section from one village to another",()=>{
  const result=extractWorksite({title:"Budowa drogi na odcinku od Strzelewa do Zielonczyna - etap I"});
  expect(result.location_review_status).toBe("area");expect(result.latitude).toBeUndefined();
 });
});

// BZP 2026/BZP 00612741/01 identifies the Piotrowska road in Mirosław.
// Actual saved user-qualified worksite label: "Mirosław, pow. płocki".
describe("abbreviated county qualification",()=>{
 it("treats the county as a qualifier, not a second worksite",()=>{
  const result=extractWorksite({title:"",officialPlaces:["Mirosław, pow. płocki"]});
  expect(result).toMatchObject({work_location:"Mirosław",location_review_status:"located",location_registry:expect.stringContaining("SIMC 0575781")});
  expect(result.worksite_set).toBeUndefined();
  expect(extractWorksite({title:"Budowa kanalizacji w miejscowości Mirosław, pow. płocki"})).toMatchObject({location_review_status:"located",location_registry:expect.stringContaining("0575781")});
  expect(extractBzpWorksite("Budowa kanalizacji","<p>Miejsce realizacji zamówienia: Mirosław, pow. Płocki.</p>")).toMatchObject({location_review_status:"located",location_registry:expect.stringContaining("0575781")});
 });
 it("keeps a county-only area unpinned and a true two-county list separate",()=>{
  const county=extractWorksite({title:"Roboty budowlane",officialPlaces:["pow. płocki"]});
  expect(county.location_review_status).toBe("area");expect(county.latitude).toBeUndefined();
  const list=extractWorksite({title:"Roboty budowlane",officialPlaces:["Mirosław, pow. płocki; Łekno, pow. wągrowiecki"]});
  expect(list.worksite_set).toMatchObject({completeness:"complete",expected_count:2,points:expect.arrayContaining([expect.objectContaining({simc:"0575781"}),expect.objectContaining({label:expect.stringContaining("Łekno")})])});
  expect(list.latitude).toBeUndefined();
  const bad=extractWorksite({title:"",officialPlaces:["Mirosław, pow. zupełnie nieznany"]});
  expect(bad.latitude).toBeUndefined();
 });
});
