import {expect,test} from "vitest";
import {canonicalPlatformCard,platformIdentityPatterns,reviewPlatformNotice,platformCaseFields} from "../lib/tenders/platform-manual";
import {defaults} from "../lib/tenders/policy";
const now=new Date("2026-12-25T05:00:00Z");
const base={provider:"oneplace",url:"https://oneplace.marketplanet.pl/pl/zapytania-ofertowe-przetargi/-/rfp/view/1234567/test-karta",title:"Budowa kanalizacji sanitarnej",buyer:"Syntetyczny nabywca",reference:"TEST",place:"Łekno, powiat wągrowiecki",deadline:"2027-01-11T09:00",evidence:"Miejsce robót: Łekno; termin 11.01.2027 09:00.",confirmSource:true};
const scope={...defaults,radius_km:60},pro="https://e-propublico.pl/Ogloszenia/Details/F4B1720E-DD15-4B21-9E21-1A4FF4E5F65B";
test("exact public OnePlace and ProPublico identity, no arbitrary URLs or hidden endpoints",()=>{
 expect(canonicalPlatformCard(base.url)?.id).toBe("1234567");
 expect(canonicalPlatformCard(base.url.replace("/pl/","/en/").replace("test-karta","other"))?.id).toBe("1234567");
 expect(canonicalPlatformCard(pro)).toMatchObject({provider:"propublico",id:"f4b1720e-dd15-4b21-9e21-1a4ff4e5f65b",url:pro.replace("F4B1720E-DD15-4B21-9E21-1A4FF4E5F65B","f4b1720e-dd15-4b21-9e21-1a4ff4e5f65b")});
 for(const x of [base.url+"?token=1",pro+"#x",base.url.replace("marketplanet.pl","marketplanet.pl.evil.test"),base.url.replace("https://","https://user@"),base.url.replace("1234567","01234567"),pro.replace("Ogloszenia/Details","api/get"),pro.replace("https:","http:")])expect(canonicalPlatformCard(x)).toBeNull();
 expect(platformIdentityPatterns("oneplace","1234567")).toHaveLength(3);expect(platformIdentityPatterns("oneplace","1%")).toEqual([]);
});
test("manual public record preserves source, location, future deadline and no automatic access",()=>{
 const r=reviewPlatformNotice(base,scope,now),row=platformCaseFields(r);
 expect(row).toMatchObject({source:"manual",external_id:"oneplace:1234567",status:"new",source_url:base.url,procedure_url:base.url,offer_deadline:"2027-01-11T08:00:00.000Z"});
 expect(row.notes).toContain("nie skan");expect(row.notes).toContain("OnePlace");
 const p=reviewPlatformNotice({...base,provider:"propublico",url:pro},scope,now);
 expect(platformCaseFields(p).external_id).toBe("propublico:f4b1720e-dd15-4b21-9e21-1a4ff4e5f65b");
 expect(p.digest).not.toBe(r.digest);
 expect(reviewPlatformNotice({...base,url:base.url.replace("/pl/","/en/")},scope,now).source.id).toBe(r.source.id);
});
test("reject invalid scope, provider mismatch, expired date and unclear location",()=>{
 for(const patch of [{provider:"propublico"},{confirmSource:false},{place:"Warszawa"},{place:"Łekno"},{deadline:"2026-12-24T11:00"},{title:"Zakup samochodu"},{evidence:""}])expect(()=>reviewPlatformNotice({...base,...patch},scope,now)).toThrow();
 expect(()=>reviewPlatformNotice(base,{...scope,radius_km:10},now)).toThrow();
});
