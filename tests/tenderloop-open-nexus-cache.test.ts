import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test,vi} from "vitest";
import {captureOpenNexusHour,projectOpenNexusCacheNotice,type CaptureClaim,type CaptureRpc} from "../lib/tenders/open-nexus-capture";
import {parseOpenNexusHourly} from "../lib/tenders/open-nexus-hourly";
const head="data_rozpoczecia,data_zakonczenia,firma_wystawiajaca,nazwisko_i_imie_wystawiajacego,email,telefon,nazwa,link,termin_platnosci,najwczesniejszy_termin_dostawy,napozniejszy_termin_dostawy,opcja_transportu,adres_dostawy,wymagania_dodatkowe,opis_dodatkowy_ON,przedmiot_zapytania,id_zapytania,opis_i_specyfikacja";
const now=new Date("2026-12-23T00:08:00Z"),lastModified="Tue, 22 Dec 2026 23:59:05 GMT",previousWindowStart="2026-12-22T22:00:00Z";
const r=["2026-12-23 00:45:00","2027-01-05 09:00:00","Gmina Poznań","Private Contact Sentinel","do-not-persist@example.test","999999999","Remont szkoły w Wągrowcu","https://platformazakupowa.pl/transakcja/12345","","","","","Warszawa","","","","12345","Roboty w Wągrowcu"];
const csv=new TextEncoder().encode(head+"\n"+r.map(s=>'"'+s+'"').join(","));
const n=()=>projectOpenNexusCacheNotice(parseOpenNexusHourly(csv,{now,lastModified,previousWindowStart}).notices[0]);
test("isolated cache disabled default, atomic hourly reservation, non-whitelisted rejection, real coverage and role denial",async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;");
 await db.exec(await readFile(new URL("../supabase/migrations/20261223001000_tenderloop_open_nexus_cache.sql",import.meta.url),"utf8"));
 await db.exec("insert into public.tender_open_nexus_capture_hours(window_start) values(date_trunc('hour',clock_timestamp(),'UTC')-interval '20 days')");
 await db.exec("set role service_role");
 const call=async<T>(sql:string,args:unknown[]=[])=> (await db.query<{r:T}>(sql,args)).rows[0].r;
 const claim=()=>call<CaptureClaim>("select public.claim_tender_open_nexus_hour() r");
 expect(await claim()).toEqual({state:"disabled"});
 expect(await call("select public.prune_tender_open_nexus_expired(1) r")).toBe(1);
 expect(await call("select public.set_tender_open_nexus_capture_enabled(true) r")).toBe(true);
 const a=await claim();expect(a.state).toBe("claimed");if(a.state!=="claimed")throw Error("not claimed");
 expect(await claim()).toMatchObject({state:"duplicate",status:"running"});
 await expect(db.exec("select claim_token from public.tender_open_nexus_capture_hours")).rejects.toMatchObject({code:"42501"});
 expect(await call("select public.tender_open_nexus_coverage(3) r")).toMatchObject({enabled:true,schedulerInstalled:false,windows:[{state:"running",rowCount:null},{state:"not_captured"},{state:"not_captured"}]});
 const finish=(notices:unknown[],token=a.token,status="ok",freshness="verified")=>call("select public.finish_tender_open_nexus_hour($1,$2,$3,$4,$5,$6,0,0,$7::jsonb) r",[a.windowStart,token,status,freshness,freshness==="verified"?new Date(Date.parse(a.windowEnd)-60000).toISOString():null,notices.length,JSON.stringify(notices)]);
 expect(await finish([n()],"00000000-0000-4000-8000-000000000000")).toEqual({state:"not_claimed"});
 await expect(finish([{...n(),email:"no"}])).rejects.toMatchObject({code:"22023"});
 await expect(finish([{...n(),title:{private:"no"}}])).rejects.toMatchObject({code:"22023"});
 await expect(finish([n()],a.token,"ok","unknown")).rejects.toMatchObject({code:"22023"});
 await expect(finish([n(),n()])).rejects.toMatchObject({code:"23505"});
 expect((await db.query<{count:number}>("select count(*)::int count from public.tender_open_nexus_public_notices")).rows[0].count).toBe(0);
 expect(n()).toMatchObject({location_review_status:"located",work_location:"Wągrowiec",location_simc:expect.stringMatching(/^\d{7}$/)});
 expect(await finish([n()])).toEqual({state:"finished",status:"ok",accepted:1});
 expect(await finish([n()])).toEqual({state:"duplicate",status:"ok"});
 expect(await call("select public.tender_open_nexus_coverage(3) r")).toMatchObject({windows:[{state:"ok",freshness:"verified",rowCount:1,acceptedCount:1},{state:"not_captured"},{state:"not_captured"}]});
 const rows=(await db.query("select * from public.tender_open_nexus_public_notices")).rows;expect(JSON.stringify(rows)).not.toMatch(/Private Contact Sentinel|do-not-persist|999999999|Warszawa/);
 await db.exec("reset role");
 await db.query("insert into public.tender_open_nexus_capture_hours(window_start) values($1::timestamptz-interval '1 hour')",[a.windowStart]);
 const prior=(await db.query<{window_start:string;claim_token:string}>("select window_start,claim_token from public.tender_open_nexus_capture_hours where status='running'")).rows[0];
 await db.exec("set role service_role");
 await call("select public.set_tender_open_nexus_capture_enabled(false) r");
 expect(await call("select public.finish_tender_open_nexus_hour($1,$2,'ok','verified',$3,0,0,0,'[]'::jsonb) r",[prior.window_start,prior.claim_token,new Date(Date.parse(prior.window_start)+59*60000).toISOString()])).toEqual({state:"cancelled",status:"cancelled"});
 expect(await call("select public.tender_open_nexus_coverage(3) r")).toMatchObject({enabled:false,windows:[{state:"ok"},{state:"cancelled"},{state:"not_captured"}]});
 await expect(db.exec("delete from public.tender_open_nexus_public_notices")).rejects.toMatchObject({code:"42501"});
 for(const role of ["anon","authenticated"]){await db.exec(`reset role;set role ${role}`);await expect(claim()).rejects.toMatchObject({code:"42501"});await expect(db.exec("select * from public.tender_open_nexus_public_notices")).rejects.toMatchObject({code:"42501"});await expect(db.exec("select public.tender_open_nexus_coverage(1)")).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);
test("capture orchestration makes one fixture request only after authorization and claim",async()=>{
 const mock=vi.fn(async()=>new Response(csv,{headers:{"Content-Type":"text/csv","Last-Modified":lastModified}}));
 const claim=vi.fn(async()=>({state:"claimed" as const,windowStart:"2026-12-22T23:00:00Z",windowEnd:"2026-12-23T00:00:00Z",now:now.toISOString(),token:"fixture-token",previousWindowStart}));
 const finish=vi.fn(async()=>({state:"finished" as const,status:"ok",accepted:1}));const rpc:CaptureRpc={claim,finish};
 expect(await captureOpenNexusHour(rpc,{authorized:false,fetchImpl:mock as typeof fetch})).toEqual({state:"disabled"});expect(claim).not.toHaveBeenCalled();expect(mock).not.toHaveBeenCalled();
 expect(await captureOpenNexusHour(rpc,{authorized:true,fetchImpl:mock as typeof fetch})).toMatchObject({state:"finished",accepted:1});expect(mock).toHaveBeenCalledTimes(1);expect(finish).toHaveBeenCalledWith(expect.objectContaining({p_notices:[n()],p_status:"ok",p_freshness:"verified",p_row_count:1}));
 const duplicate:CaptureRpc={claim:async()=>({state:"duplicate",status:"running"}),finish};expect(await captureOpenNexusHour(duplicate,{authorized:true,fetchImpl:mock as typeof fetch})).toMatchObject({state:"duplicate"});expect(mock).toHaveBeenCalledTimes(1);
});
test("cache projection does not promote partial multisite or unproven location",()=>{const p=parseOpenNexusHourly(csv,{now,lastModified,previousWindowStart}).notices[0];const unproven=projectOpenNexusCacheNotice({...p,location_registry:undefined});expect(unproven.latitude).toBeUndefined();expect(unproven.location_review_status).toBe("pending");const complex=projectOpenNexusCacheNotice({...p,location_review_status:"multi_site"});expect(complex.has_complex_worksites).toBe(true);expect(complex.latitude).toBeUndefined();});
