import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {industryHints} from "../lib/tenders/daily-brief";
import {quickIndustryHints} from "../lib/tenders/preference-agent";

const pila={title:"Modernizacja nawierzchni korytarza i klatki schodowej w ZSG w Pile w ramach projektu „Wsparcie ogólnodostępnych szkół i placówek systemu oświaty PP w prowadzeniu skutecznej edukacji włączającej”",source:"bzp",sourceUrl:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/08df64e9-b4af-6151-2a2b-3b0001dadf0e",sourceRevisionPublishedAt:null,originalCpvCodes:["45453000"]};

const uap={title:"„Przebudowa i dostosowanie toalety w bud. C do potrzeb OzN i OSP”",source:"bzp",sourceUrl:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/08df64d5-fd0b-49de-2a2b-3b0001dadb75",sourceRevisionPublishedAt:null,originalCpvCodes:["33196200","45211310","45262700","45300000","45332400","45400000"]};

describe("quick facts use verified source CPV, not just the abbreviated notice title",()=>{
 it("recovers source-supported branches omitted in quick facts for UAP 00618035/01",()=>{
  expect(industryHints(uap.title)).toEqual([]);
  expect(quickIndustryHints(pila)).toEqual([{label:"Budowlana",basis:"tytuł / CPV"}]);
  expect(quickIndustryHints(uap)).toEqual([{label:"Budowlana",basis:"CPV"},{label:"Sanitarna",basis:"CPV"}]);
 });
 it("does not promote a stale, unlinked, broad, manually entered, or missing-revision CPV",()=>{
  for(const changed of [{sourceRevisionPublishedAt:"2026-12-29T10:00:00Z"},{sourceUrl:null},{originalCpvCodes:["45000000","45400000"]},{source:"manual"},{sourceRevisionPublishedAt:undefined}])
   expect(quickIndustryHints({...uap,...changed})).toEqual([]);
 });
 it("keeps title signals distinct and avoids duplicate labels when supported by both sources",()=>{
  expect(quickIndustryHints({...pila,title:"Remont budynku szkoły"})).toEqual([{label:"Budowlana",basis:"tytuł / CPV"}]);
  expect(quickIndustryHints({...pila,title:"Remont budynku szkoły",sourceUrl:null})).toEqual([{label:"Budowlana",basis:"tytuł"}]);
 });
 it("uses the same source guard in the actual quick facts disclosure",()=>{
  const text=readFileSync("components/company/TenderLoop.tsx","utf8");
  expect(text).toContain("quickIndustryHints({title:tender.title");
  expect(text).toContain("sourceRevisionPublishedAt:tender.source_revision_published_at");
  expect(text).toContain("n.basis");
 });
});
