import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ env: vi.fn(), service: vi.fn(), fetchFeeds: vi.fn(), scan: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenders/cron", () => import("../lib/tenders/cron"));
vi.mock("@/lib/tenders/bzp-regions", () => import("../lib/tenders/bzp-regions"));
vi.mock("@/lib/env", () => ({ getOptionalEnv: mock.env }));
vi.mock("@/lib/supabase/service", () => ({ createServiceSupabaseClient: mock.service }));
vi.mock("../lib/tenders/scanner", () => ({ fetchTenderFeeds: mock.fetchFeeds,localityPriority:vi.fn(()=>100) }));
vi.mock("../lib/tenders/run-scan", () => ({ runTenderScan: mock.scan, isTenderRelevant: vi.fn(() => true) }));

import { GET as summer } from "../app/api/cron/tenderloop-summer/route";
import { GET as winter } from "../app/api/cron/tenderloop-winter/route";
import { POST as scheduled } from "../app/api/cron/tenderloop-scheduled/route";
import { POST as repair } from "../app/api/cron/tenderloop-repair/route";
import { POST as regional } from "../app/api/cron/tenderloop-regional/route";

describe("TenderLoop production cron entry points", () => {
  afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });
  it.each([summer,winter])("requires the configured CRON_SECRET before any DB access", async (handler) => {
    mock.env.mockReturnValue("synthetic-secret");
    for (const authorization of ["", "Bearer wrong", "Bearer xxxxxxxxxxxxxxxx"]) {
      expect((await handler(new Request("https://tender.test/cron",{headers:{authorization}}))).status).toBe(401);
    }
    mock.env.mockReturnValue(undefined);
    expect((await handler(new Request("https://tender.test/cron",{headers:{authorization:"Bearer synthetic-secret"}}))).status).toBe(401);
    expect(mock.service).not.toHaveBeenCalled();
    expect(mock.fetchFeeds).not.toHaveBeenCalled();
  });
  it("uses only its own credential, permits a same-day catch-up, and shares the feed lazily", async () => {
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-22T21:15:00Z"));
    mock.env.mockImplementation((key:string)=>key==="TENDERLOOP_CRON_SECRET"?"dedicated-secret":"global-secret");
    const request=(secret:string,age=0)=>{
      const issued=Math.floor(Date.now()/1000)-age;
      const mac=createHmac("sha256",secret).update(`tenderloop:daily:v1:${issued}`).digest("hex");
      return new Request("https://tender.test/api/cron/tenderloop-scheduled",{method:"POST",headers:{authorization:`TenderLoop v1:${issued}:${mac}`}});
    };
    expect((await scheduled(request("global-secret"))).status).toBe(401);
    expect((await scheduled(request("dedicated-secret",301))).status).toBe(401);
    expect((await scheduled(request("dedicated-secret",-31))).status).toBe(401);
    const settings=[{workspace_id:"w1",sources:["bzp"],keywords:[]},{workspace_id:"w2",sources:["ted"],keywords:[]}];
    const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),returns:vi.fn().mockResolvedValue({data:settings,error:null})};
    mock.service.mockReturnValue({from:vi.fn().mockReturnValue(query)});
    mock.fetchFeeds.mockResolvedValue({notices:[{source:"bzp"},{source:"ted"}],sources:[{source:"bzp",status:"ok"},{source:"ted",status:"ok"}]});
    mock.scan.mockImplementation(async ({loadFeeds,settings}: {loadFeeds:()=>Promise<{notices:{source:string}[]}>;settings:{sources:string[]}})=>{
      const feed=await loadFeeds();expect(feed.notices.map(n=>n.source)).toEqual(settings.sources);return {status:"ok"};
    });
    const response=await scheduled(request("dedicated-secret"));
    expect(response.status).toBe(200);const result=await response.json();expect(result).toMatchObject({ok:true,workspaces:2,day:"2026-12-22"});expect(result).not.toHaveProperty("results");
    expect(mock.fetchFeeds).toHaveBeenCalledTimes(1);expect(mock.scan).toHaveBeenCalledTimes(2);
    mock.fetchFeeds.mockClear();mock.scan.mockResolvedValue({status:"running",deduplicated:true});
    const duplicate=await scheduled(request("dedicated-secret"));
    expect(duplicate.status).toBe(207);expect(mock.fetchFeeds).not.toHaveBeenCalled();
  });
  it("binds a post-deployment repair signature to one workspace and uses a separate claim",async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-22T21:15:00Z"));mock.env.mockReturnValue("dedicated-secret");
    const workspace="10000000-0000-4000-8000-000000000001",other="10000000-0000-4000-8000-000000000002",issued=Math.floor(Date.now()/1000);
    const sign=(message:string)=>createHmac("sha256","dedicated-secret").update(message).digest("hex");
    const request=(id:string,message:string)=>new Request("https://tender.test/api/cron/tenderloop-repair?workspaceId="+id,{method:"POST",headers:{authorization:`TenderLoop v1:${issued}:${sign(message)}`}});
    expect((await repair(request(workspace,`tenderloop:daily:v1:${issued}`))).status).toBe(401);
    expect((await repair(request(other,`tenderloop:repair:v1:${workspace}:${issued}`))).status).toBe(401);
    expect(mock.service).not.toHaveBeenCalled();
    const settings=[{workspace_id:workspace,sources:["bzp"],keywords:[]}];const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),returns:vi.fn().mockResolvedValue({data:settings,error:null})};
    mock.service.mockReturnValue({from:vi.fn().mockReturnValue(query)});mock.scan.mockResolvedValue({status:"ok"});
    expect((await repair(request(workspace,`tenderloop:repair:v1:${workspace}:${issued}`))).status).toBe(200);
    expect(query.eq).toHaveBeenCalledWith("workspace_id",workspace);expect(mock.scan).toHaveBeenCalledWith(expect.objectContaining({workspaceId:workspace,mode:"repair"}));
  });
  it("requires a separate signature bound to the workspace and province for older notices",async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-22T21:15:00Z"));mock.env.mockReturnValue("dedicated-secret");
    const workspace="10000000-0000-4000-8000-000000000001",issued=Math.floor(Date.now()/1000);
    const sign=(message:string)=>createHmac("sha256","dedicated-secret").update(message).digest("hex");
    const req=(province:string,message:string)=>new Request(`https://tender.test/api/cron/tenderloop-regional?workspaceId=${workspace}&province=${province}`,{method:"POST",headers:{authorization:`TenderLoop v1:${issued}:${sign(message)}`}});
    expect((await regional(req("PL30",`tenderloop:repair:v1:${workspace}:${issued}`))).status).toBe(401);
    expect((await regional(req("PL04",`tenderloop:regional:v1:${workspace}:PL30:${issued}`))).status).toBe(401);
    expect((await regional(req("__proto__",`tenderloop:regional:v1:${workspace}:__proto__:${issued}`))).status).toBe(401);
    expect(mock.service).not.toHaveBeenCalled();
    const settings=[{workspace_id:workspace,sources:["bzp"],keywords:[]}];const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),returns:vi.fn().mockResolvedValue({data:settings,error:null})};
    mock.service.mockReturnValue({from:vi.fn().mockReturnValue(query)});mock.fetchFeeds.mockResolvedValue({notices:[],sources:[]});mock.scan.mockImplementation(async ({loadFeeds}:{loadFeeds:()=>Promise<unknown>})=>{await loadFeeds();return {status:"ok"};});
    expect((await regional(req("PL30",`tenderloop:regional:v1:${workspace}:PL30:${issued}`))).status).toBe(200);
    expect(query.eq).toHaveBeenCalledWith("workspace_id",workspace);expect(mock.scan).toHaveBeenCalledWith(expect.objectContaining({workspaceId:workspace,mode:"regional",regionalProvince:"PL30"}));expect(mock.fetchFeeds).toHaveBeenCalledWith(expect.objectContaining({regionalProvince:"PL30"}));
  });
  it("binds every explicit regional date slice to a v2 signature and rejects replay across windows",async()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-22T21:15:00Z"));mock.env.mockReturnValue("dedicated-secret");
    const workspace="10000000-0000-4000-8000-000000000001",issued=Math.floor(Date.now()/1000);
    const sign=(message:string)=>createHmac("sha256","dedicated-secret").update(message).digest("hex");
    const v2=`tenderloop:regional:v2:${workspace}:PL30:d31-40:${issued}`;
    const req=(window:string,version:string,message:string,province="PL30",id=workspace)=>new Request(`https://tender.test/api/cron/tenderloop-regional?workspaceId=${id}&province=${province}&window=${window}`,{method:"POST",headers:{authorization:`TenderLoop ${version}:${issued}:${sign(message)}`}});
    expect((await regional(req("d41-50","v2",v2))).status).toBe(401);
    expect((await regional(req("d31-40","v2",v2,"PL04"))).status).toBe(401);
    expect((await regional(req("d31-40","v2",v2,"PL30","10000000-0000-4000-8000-000000000002"))).status).toBe(401);
    expect((await regional(req("d31-40","v1",`tenderloop:regional:v1:${workspace}:PL30:${issued}`))).status).toBe(401);
    expect((await regional(req("d31-40&window=recent","v2",v2))).status).toBe(401);
    expect((await regional(req("__proto__","v2",v2))).status).toBe(401);
    expect(mock.service).not.toHaveBeenCalled();
    const settings=[{workspace_id:workspace,sources:["bzp"],keywords:[]}];const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),returns:vi.fn().mockResolvedValue({data:settings,error:null})};
    mock.service.mockReturnValue({from:vi.fn().mockReturnValue(query)});mock.fetchFeeds.mockResolvedValue({notices:[],sources:[]});mock.scan.mockImplementation(async ({loadFeeds}:{loadFeeds:()=>Promise<unknown>})=>{await loadFeeds();return {status:"ok"};});
    expect((await regional(req("d31-40","v2",v2))).status).toBe(200);
    expect(mock.scan).toHaveBeenCalledWith(expect.objectContaining({workspaceId:workspace,mode:"regional",regionalProvince:"PL30",regionalWindow:"d31-40"}));
    expect(mock.fetchFeeds).toHaveBeenCalledWith(expect.objectContaining({regionalProvince:"PL30",regionalWindow:"d31-40"}));
  });
  it("skips a valid invocation outside the Warsaw hour without touching the service", async () => {
    vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-22T18:45:00Z"));
    mock.env.mockReturnValue("synthetic-secret");
    const result=await summer(new Request("https://tender.test/cron",{headers:{authorization:"Bearer synthetic-secret"}}));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ok:true,skipped:expect.any(String)});
    expect(mock.service).not.toHaveBeenCalled();
  });
});
