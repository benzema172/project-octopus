import {createHmac} from "node:crypto";
import {afterEach,beforeEach,describe,it,expect,vi} from "vitest";
const mock=vi.hoisted(()=>({env:vi.fn(),service:vi.fn(),rpc:vi.fn(),fetch:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/env",()=>({getOptionalEnv:mock.env}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:mock.service}));
vi.mock("@/lib/tenders/open-nexus-cron",()=>import("../lib/tenders/open-nexus-cron"));
import * as route from "../app/api/cron/tenderloop-open-nexus/route";
const now=new Date("2026-12-23T00:08:00Z"),secret="dedicated-fixture-secret",epoch=Math.floor(now.valueOf()/1000),url="https://test.example/api/cron/tenderloop-open-nexus";
const token="10000000-0000-4000-8000-000000000001",claim={state:"claimed",windowStart:"2026-12-22T23:00:00Z",windowEnd:"2026-12-23T00:00:00Z",now:now.toISOString(),token,previousWindowStart:"2026-12-22T22:00:00Z"};
const auth=(scope="open-nexus:v1",issued=epoch,key=secret)=>`TenderLoop v1:${issued}:${createHmac("sha256",key).update(`tenderloop:${scope}:${issued}`).digest("hex")}`;
const req=(authorization=auth(),suffix="",body?:string)=>new Request(url+suffix,{method:"POST",headers:{authorization},...(body!==undefined&&{body})});
const csvHeader="data_rozpoczecia,data_zakonczenia,firma_wystawiajaca,nazwisko_i_imie_wystawiajacego,email,telefon,nazwa,link,termin_platnosci,najwczesniejszy_termin_dostawy,napozniejszy_termin_dostawy,opcja_transportu,adres_dostawy,wymagania_dodatkowe,opis_dodatkowy_ON,przedmiot_zapytania,id_zapytania,opis_i_specyfikacja";
const csvRow=["2026-12-23 00:45:00","2027-01-05 09:00:00","Gmina Poznań","Private Contact Sentinel","do-not-persist@example.test","999999999","Remont szkoły w Wągrowcu","https://platformazakupowa.pl/transakcja/12345","","","","","Warszawa","","","","12345","Roboty w Wągrowcu"].map(s=>'"'+s+'"').join(",");
describe("independent signed Open Nexus capture route",()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(now);mock.env.mockImplementation((key:string)=>key==="TENDERLOOP_CRON_SECRET"?secret:"wrong-global-secret");mock.service.mockReturnValue({rpc:mock.rpc});vi.stubGlobal("fetch",mock.fetch);});
 afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.resetAllMocks();});
 it("POST only, requires scoped secret and valid timestamp before DB/provider",async()=>{
  expect(route).not.toHaveProperty("GET");expect((await route.POST(new Request(url))).status).toBe(405);
  for(const a of ["", "Bearer "+secret,"TenderLoop v1:123:qq",auth("daily:v1"),auth("regional:v1:workspace:PL30"),auth("repair:v1:workspace"),auth("open-nexus:v1",epoch-301),auth("open-nexus:v1",epoch+31),auth("open-nexus:v1",epoch,"wrong-global-secret")])expect((await route.POST(req(a))).status).toBe(401);
  // Valid <=5-minute old signature issued during preceding UTC hour cannot replay.
  vi.setSystemTime(new Date("2026-12-23T00:01:00Z"));expect((await route.POST(req(auth("open-nexus:v1",Math.floor(Date.parse("2026-12-22T23:59:30Z")/1000))))).status).toBe(401);
  vi.setSystemTime(now);mock.env.mockReturnValue(undefined);expect((await route.POST(req())).status).toBe(401);expect(mock.env).toHaveBeenCalledWith("TENDERLOOP_CRON_SECRET");expect(mock.service).not.toHaveBeenCalled();expect(mock.fetch).not.toHaveBeenCalled();
 });
 it("rejects query/body workspace or activation inputs without DB or provider",async()=>{expect((await route.POST(req(auth(),"?workspaceId=secret"))).status).toBe(400);expect((await route.POST(req(auth(),"",'{"enabled":true}'))).status).toBe(400);expect((await route.POST(req(auth(),"", " ".repeat(129)+"{}"))).status).toBe(400);expect(mock.service).not.toHaveBeenCalled();expect(mock.fetch).not.toHaveBeenCalled();});
 it("disabled and duplicate claims never GET; responses whitelist state/status",async()=>{mock.rpc.mockResolvedValueOnce({data:{state:"disabled",token},error:null}).mockResolvedValueOnce({data:{state:"duplicate",status:"running",token,workspace:"private"},error:null});const a=await route.POST(req(auth(),"","{}"));expect(a.status).toBe(200);expect(await a.json()).toEqual({state:"disabled"});const b=await route.POST(req());expect(await b.json()).toEqual({state:"duplicate",status:"running"});expect(mock.rpc.mock.calls).toEqual([["claim_tender_open_nexus_hour"],["claim_tender_open_nexus_hour"]]);expect(mock.fetch).not.toHaveBeenCalled();});
 it("authorized fixture invokes exact RPCs once and projects normalized public data only",async()=>{
  mock.rpc.mockResolvedValueOnce({data:claim,error:null}).mockResolvedValueOnce({data:{state:"finished",status:"ok",accepted:1,token,workspace:"private",raw:"private"},error:null});
  mock.fetch.mockResolvedValueOnce(new Response(csvHeader+"\n"+csvRow,{headers:{"Content-Type":"text/csv","Last-Modified":"Tue, 22 Dec 2026 23:59:05 GMT"}}));
  const res=await route.POST(req());expect(res.status).toBe(200);expect(res.headers.get("Cache-Control")).toBe("no-store");expect(await res.json()).toEqual({state:"finished",status:"ok",accepted:1});expect(mock.fetch).toHaveBeenCalledTimes(1);expect(mock.rpc).toHaveBeenCalledTimes(2);expect(mock.rpc).toHaveBeenNthCalledWith(2,"finish_tender_open_nexus_hour",expect.objectContaining({p_token:token,p_window_start:claim.windowStart,p_status:"ok",p_freshness:"verified",p_source_modified_at:"2026-12-22T23:59:05.000Z",p_row_count:1,p_notices:[expect.objectContaining({external_id:"12345",work_location:"Wągrowiec"})]}));
  expect(JSON.stringify(mock.rpc.mock.calls)).not.toMatch(/Private Contact Sentinel|do-not-persist|999999999|Warszawa/);
 });
 it("reservation mismatch or RPC failure has no provider retry and no sensitive error",async()=>{mock.rpc.mockResolvedValueOnce({data:{...claim,windowStart:"2026-12-23T00:00:00Z"},error:null});const bad=await route.POST(req());expect(bad.status).toBe(503);expect(await bad.json()).toEqual({state:"error"});expect(mock.fetch).not.toHaveBeenCalled();mock.rpc.mockResolvedValueOnce({data:claim,error:null}).mockResolvedValueOnce({data:null,error:{message:"private database failure"}});mock.fetch.mockResolvedValueOnce(new Response(csvHeader,{headers:{"Content-Type":"text/csv","Last-Modified":"Tue, 22 Dec 2026 23:59:05 GMT"}}));const failed=await route.POST(req());expect(failed.status).toBe(503);expect(await failed.json()).toEqual({state:"error"});expect(mock.fetch).toHaveBeenCalledTimes(1);});
});
