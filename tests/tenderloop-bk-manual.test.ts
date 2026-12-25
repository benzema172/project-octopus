import {describe,expect,it} from "vitest";
import {bkCaseFields,canonicalBk,reviewBkNotice} from "../lib/tenders/bk-manual";
import {defaults} from "../lib/tenders/policy";
const now=new Date("2026-12-25T05:00:00Z");
const input={url:"https://bazakonkurencyjnosci.funduszeeuropejskie.gov.pl/ogloszenia/299241",title:"Budowa kanalizacji sanitarnej",buyer:"Przykładowy zamawiający z Warszawy",reference:"BK-test",place:"Łekno, powiat wągrowiecki",deadline:"2027-01-11T09:00",evidence:"Miejsce robót: Łekno, powiat wągrowiecki; termin ofert: 11.01.2027 09:00.",confirmSource:true};
const scope={...defaults,radius_km:60};
describe("selected BK intake",()=>{
 it("validates real canonical card shape; no hidden API, credentials, query, spoofed host, training site",()=>{
  expect(canonicalBk(input.url+"/")).toEqual({id:"299241",url:input.url});
  for(const u of [input.url+"?id=2",input.url+"#x",input.url.replace("https:","http:"),input.url.replace("bazakonkurencyjnosci","szkol-bazakonkurencyjnosci"),input.url.replace("gov.pl","gov.pl.evil.test"),input.url.replace("https://","https://user@"),input.url.replace("/ogloszenia/","/api/files/"),input.url.replace("299241","0299241")])expect(canonicalBk(u)).toBeNull();
 });
 it("locates only the attested site from local registry, records Polish time, stable canonical ID, attribution and provenance",()=>{
  const r=reviewBkNotice(input,scope,now),row=bkCaseFields(r);
  expect(r.location.distance).toBeLessThan(12);expect(r.location.accuracy).toBe(5);expect(r.deadline).toBe("2027-01-11T08:00:00.000Z");
  expect(r.industries).toContain("sanitary");expect(row).toMatchObject({source:"manual",external_id:"bk:299241",status:"new",source_url:input.url});
  expect(row.notes).toContain("Ministerstwo Funduszy i Polityki Regionalnej");expect(row.notes).toContain("2026-12-25");expect(row.notes).toContain(input.evidence);
  expect(reviewBkNotice({...input,url:input.url+"/"},scope,now).digest).toBe(r.digest);
  expect(reviewBkNotice({...input,evidence:input.evidence+" Korekta."},scope,now).digest).not.toBe(r.digest);
  expect(reviewBkNotice(input,{...scope,radius_km:50},now).digest).not.toBe(r.digest);
 });
 it("rejects expired or impossible/ambiguous date, unconfirmed, wrong branch, ambiguous or out-of-radius site",()=>{
  for(const patch of [{confirmSource:false},{deadline:"2026-12-24T11:00"},{deadline:"2027-02-30T09:00"},{deadline:"2027-03-28T02:30"},{deadline:"2027-10-31T02:30"},{title:"Zakup samochodu"},{place:"Warszawa"},{place:"Łekno"},{place:"Łekno, powiat wągrowiecki; Poznań"},{place:"Nieznana miejscowość"},{evidence:""}])
   expect(()=>reviewBkNotice({...input,...patch},scope,now)).toThrow();
  expect(()=>reviewBkNotice(input,{...scope,radius_km:10},now)).toThrow(/granicy/);
 });
});
