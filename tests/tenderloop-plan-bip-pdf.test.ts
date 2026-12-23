import {describe,it,expect,vi} from "vitest";
import {PDF_BIP_SOURCES,genericPlanYearLinks,latestGenericPlanAttachment,parseGenericPlanIdentity,discoverGenericBipPlans} from "../lib/tenders/plan-discovery-bip-pdf";
const [rogozno,damaslawek]=PDF_BIP_SOURCES;
const ri='<a href="https://bip.rogozno.pl/zamowienia-publiczne-2026.html">Zamówienia publiczne 2026</a>';
const rp='<a href="files/file_add/download/7820_plan-zamowien-na-22102026.pdf" download>Plan postępowań nr 6</a><a href="files/file_add/download/7793_plan-postepowan-nr-5.pdf">Plan postępowań nr 5</a>';
const di='<a href="/kategorie/438-2026/artykuly/2598-plan-postepowan-o-udzielenie-zamowien-na-rok-2026?lang=PL">2026</a>';
const dp='<a href="https://damaslawek-api.nowoczesnagmina.pl/api/attachments/4030" title="Plan postępowań o udzielenie zamówień na rok 2026-aktualizacja-5.pdf">Plan</a><a href="https://damaslawek-api.nowoczesnagmina.pl/api/attachments/3936" title="Plan postępowań o udzielenie zamówień na rok 2026-aktualizacja-4.pdf">Plan</a>';
// Selected exact header items from the official Rogoźno and Damasławek PDFs, verified 23.12.2026.
const header=(name:string,date:string,ref:string)=>["Plan postępowań o udzielenie zamówień na rok","2","0","2","6","Wersja nr","6","Zamieszczony w Biuletynie Zamówień Publicznych w dniu "+date+" nr "+ref,"Zamawiający:","Nazwa: "+name];
const html=async(url:string)=>url===rogozno.url?ri:url===damaslawek.url?di:url.includes("rogozno.pl")?rp:dp;
describe("additional verified public BIP plan source adapters",()=>{
 it("extracts only actual current/next year anchor on the pinned host",()=>{
   const r=genericPlanYearLinks(ri+'<a href="/zamowienia-publiczne-2027.html">2027</a><a href="/zamowienia-publiczne-2025.html">2025</a><a href="https://evil.test/zamowienia-publiczne-2027.html">fake</a>',rogozno,2026);
   expect(r.map(x=>x.year)).toEqual([2027,2026]);expect(r.every(x=>x.url.startsWith(rogozno.url.replace("zamowienia-publiczne.html","")))).toBe(true);
   expect(genericPlanYearLinks(di,damaslawek,2026)).toHaveLength(1);
   expect(()=>genericPlanYearLinks(di+'<a href="/kategorie/123-2026/artykuly/9999-plan-postepowan-o-udzielenie-zamowien-na-rok-2026?lang=PL">2026</a>',damaslawek,2026)).toThrow();
 });
 it("selects only the highest explicitly labelled source plan, not latest CMS id or arbitrary PDF",()=>{
   const p={url:"https://bip.rogozno.pl/zamowienia-publiczne-2026.html",year:2026};
   expect(latestGenericPlanAttachment(rp+'<a href="files/file_add/download/999999_plan-zamowien-inne.pdf">Zawiadomienie</a>',rogozno,p)).toMatchObject({url:"https://bip.rogozno.pl/files/file_add/download/7820_plan-zamowien-na-22102026.pdf",ordinal:6});
   const q=genericPlanYearLinks(di,damaslawek,2026)[0];expect(latestGenericPlanAttachment(dp,damaslawek,q)).toMatchObject({url:"https://damaslawek-api.nowoczesnagmina.pl/api/attachments/4030",ordinal:6});
   expect(latestGenericPlanAttachment(rp+'<a href="files/file_add/download/9999_plan-zamowien-inne.pdf">Plan postępowań nr 6</a>',rogozno,p)).toBeNull();
   expect(latestGenericPlanAttachment('<a href="files/file_add/download/9999_plan-zamowien-2027.pdf">Plan postępowań o udzielenie zamówień na 2027 r.</a>',rogozno,{url:"https://bip.rogozno.pl/zamowienia-publiczne-2027.html",year:2027})).toMatchObject({ordinal:1});
 });
 it("requires the actual original PDF header, exact municipal publisher, date, year and version",()=>{
   const a=header("Gmina Rogoźno","22.10.2026","2026/BZP 00058712/06/P");
   expect(parseGenericPlanIdentity(a,rogozno,2026)).toMatchObject({ref:"2026/BZP 00058712/06/P",planYear:2026,publicationDate:"2026-10-22"});
   expect(()=>parseGenericPlanIdentity(a,damaslawek,2026)).toThrow();
   expect(()=>parseGenericPlanIdentity(a,rogozno,2027)).toThrow();
   expect(()=>parseGenericPlanIdentity(a.map(s=>s==="6"?"5":s),rogozno,2026)).toThrow();
   expect(()=>parseGenericPlanIdentity(header("Gmina Rogoźno","31.02.2026","2026/BZP 00058712/06/P"),rogozno,2026)).toThrow();
 });
 it("reads at most one labelled plan per present year and accepts only exact observed Nefeni redirect",async()=>{
   const fetcher=vi.fn(async (url:string|URL|Request)=>{
    if(String(url).includes("api/attachments/4030"))return new Response(null,{status:302,headers:{Location:"https://damaslawek-docrepo-api.nowoczesnagmina.pl/api/files/4030"}});
    return new Response("%PDF-fixture",{headers:{"Content-Type":"application/pdf"}});
   });
   const inspect=vi.fn(async()=>parseGenericPlanIdentity(header("Gmina Damasławek","14.09.2026","2026/BZP 00036987/06/P"),damaslawek,2026));
   const r=await discoverGenericBipPlans(damaslawek,fetcher as typeof fetch,html,2026,inspect);
   expect(r.result).toMatchObject({status:"found",references:1});
   expect(r.items[0]).toMatchObject({ref:"2026/BZP 00036987/06/P",family:"2026/BZP 00036987",version:6,attachment:"https://damaslawek-docrepo-api.nowoczesnagmina.pl/api/files/4030"});
   expect(fetcher).toHaveBeenCalledTimes(2);expect(inspect).toHaveBeenCalledTimes(1);
 });
 it("rejects foreign redirect, unfamiliar content and unverified header; absence not a negative claim",async()=>{
   const f=vi.fn(async()=>new Response(null,{status:302,headers:{Location:"https://evil.test/api/files/4030"}}));
   const inspect=vi.fn();
   const r=await discoverGenericBipPlans(damaslawek,f as typeof fetch,html,2026,inspect);expect(r.result.status).toBe("unavailable");expect(r.items).toHaveLength(0);expect(inspect).not.toHaveBeenCalled();expect(f).toHaveBeenCalledTimes(1);
   const bad=await discoverGenericBipPlans(rogozno,vi.fn(async()=>new Response("bad",{headers:{"Content-Type":"text/html"}})) as unknown as typeof fetch,html,2026,inspect);expect(bad.result.status).toBe("unavailable");expect(inspect).not.toHaveBeenCalled();
 });
});
