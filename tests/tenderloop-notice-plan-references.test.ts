import {describe,it,expect} from "vitest";
import {extractNoticePlanReference,readNoticePlanHint,collectNoticePlanHints,recentNoticePlanHints,WAGROWIEC_CITY_PLAN,officialNoticePlanUrl} from "../lib/tenders/notice-plan-references";
const sample="SEKCJA II – INFORMACJE PODSTAWOWE 2.8.) Zamówienie albo umowa ramowa zostały ujęte w planie postępowań: Tak 2.9.) Numer planu postępowań w BZP: 2026/BZP 00021261/12/P 2.10.) Identyfikator pozycji planu postępowań: 1.1.7 Budowa ulicy Wegnera 2.11.) O udzielenie zamówienia mogą ubiegać się wyłącznie wykonawcy: Nie SEKCJA III";
const hint={ref:"2026/BZP 00021261/12/P",positions:["1.1.7"],positionsIncomplete:false,noticeNumber:"2026/BZP 00513803/01",noticeUrl:"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/08df3684-2e17-fc04-e2d6-6b000120b825",publisher:"Gmina Miejska Wągrowiec",title:"Budowa ulicy Wegnera w Wągrowcu",location:"inside",workLocation:"Wągrowiec",publishedAt:"2026-10-30T10:00:00Z"};
describe("original BZP plan links",()=>{
 it("takes exact reference and leading plan position from official numbered fields",()=>{
   expect(extractNoticePlanReference(sample)).toEqual({ref:"2026/BZP 00021261/12/P",positions:["1.1.7"],positionsIncomplete:false,positionTitle:"Budowa ulicy Wegnera"});
 });
 it("does not infer from unlabelled text, no inclusion, duplicate refs or two ambiguous position codes",()=>{
   expect(extractNoticePlanReference("2026/BZP 00021261/12/P")).toBeNull();
   expect(extractNoticePlanReference(sample.replace("postępowań: Tak","postępowań: Nie"))).toBeNull();
   expect(extractNoticePlanReference(sample.replace("2.10.)","2.9.) Numer planu postępowań w BZP: 2026/BZP 00021261/13/P 2.10.)"))).toBeNull();
   expect(extractNoticePlanReference(sample.replace("1.1.7 Budowa","1.1.7 1.1.8 Budowa"))).toMatchObject({positions:[],positionsIncomplete:true});
 });
 it("does not accept quoted plan fields outside a unique bounded section II",()=>{
   const quoted=sample.replace("SEKCJA II – INFORMACJE PODSTAWOWE","SEKCJA IV – PRZEDMIOT ZAMÓWIENIA");
   expect(extractNoticePlanReference(quoted)).toBeNull();
   expect(extractNoticePlanReference(sample.replace("SEKCJA III","")+" "+sample)).toBeNull();
   expect(extractNoticePlanReference(sample.replace("SEKCJA III","SEKCJA IV – PRZEDMIOT ZAMÓWIENIA"))).toBeNull();
   expect(extractNoticePlanReference(sample.replace("2.8.)","1.2.8.)").replace("2.9.)","1.2.9.)"))).toBeNull();
 });
 it("accepts only canonical official evidence links and local classification",()=>{
   expect(readNoticePlanHint(hint)).toEqual(hint);
   expect(readNoticePlanHint({...hint,noticeUrl:"https://evil.test/anything"})).toBeNull();
   expect(readNoticePlanHint({...hint,location:"unknown"})).toBeNull();
   expect(readNoticePlanHint({...hint,noticeNumber:"2026/BZP 00513803/02"})).toBeNull();
   expect(officialNoticePlanUrl(hint.ref)).toContain("ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile");
   expect(officialNoticePlanUrl("https://evil.test")).toBeNull();
 });
 it("keeps local duplicate evidence only once, bounds recent history and reports partial capture",()=>{
   expect(collectNoticePlanHints([hint,hint] as never[])).toMatchObject({total:1,items:[hint]});
   expect(collectNoticePlanHints([hint,{...hint,ref:"2026/BZP 00021261/13/P"}] as never[])).toMatchObject({total:0,items:[]});
   expect(collectNoticePlanHints([hint,{...hint,positions:["1.1.8"]}] as never[]).items[0]).toMatchObject({positions:[],positionsIncomplete:true});
   const recent=recentNoticePlanHints([{noticePlanHints:{total:42,items:[hint]}},{noticePlanHints:{total:1,items:[hint]}}]);
   expect(recent).toMatchObject({total:1,availableRuns:2,truncatedRuns:1});
   expect(WAGROWIEC_CITY_PLAN).toMatchObject({ref:"2026/BZP 00021261/14/P",publisher:"Gmina Miejska Wągrowiec",publicationDate:"2026-12-10"});
 });
});
