import { describe, expect, it, vi } from "vitest";
const mock=vi.hoisted(()=>({service:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:mock.service}));
import { emptyScanSettings, runTenderScan } from "../lib/tenders/run-scan";
const workspaceId="10000000-0000-4000-8000-000000000001";
const now=new Date("2026-12-22T20:01:00Z");
function service(duplicate:boolean,rpc=vi.fn()){
  const claims:unknown[]=[];const updates:unknown[]=[];
  const from=vi.fn(()=>({
    insert:(row:unknown)=>{claims.push(row);return {select:()=>({single:async()=>duplicate?{error:{code:"23505"}}:{error:null,data:{id:"run"}}})};},
    select:()=>{const q={eq:()=>q,maybeSingle:async()=>({data:{status:"ok",summary:{created:1}},error:null})};return q;},
    update:(row:unknown)=>{updates.push(row);const q={eq:()=>q,then:(resolve:(value:unknown)=>void)=>resolve({error:null})};return q;}
  }));
  mock.service.mockReturnValue({from,rpc});return {claims,updates,rpc};
}
describe("daily scan claim before shared feed",()=>{
  it("records a feed failure after claiming the Warsaw date",async()=>{
    const db=service(false);
    const loadFeeds=vi.fn(async()=>{expect(db.claims).toEqual([{workspace_id:workspaceId,run_key:"daily:2026-12-22",status:"running"}]);throw new Error("synthetic provider failure");});
    const result=await runTenderScan({workspaceId,settings:emptyScanSettings(workspaceId),mode:"daily",now,loadFeeds});
    expect(result.status).toBe("error");expect(db.updates).toMatchObject([{status:"error",summary:{sources:[],created:0}}]);
  });
  it("uses daily CSV opt-in only after the actual run claim, never on a manual or repeated run",async()=>{
    const rpc=vi.fn(async()=>({data:{state:"disabled"},error:null}));const db=service(false,rpc);
    const settings={...emptyScanSettings(workspaceId),open_nexus_daily_enabled:true};
    const loadFeeds=vi.fn(async()=>{expect(db.claims).toEqual([{workspace_id:workspaceId,run_key:"daily:2026-12-22",status:"running"}]);throw Error("fixture feed failure");});
    const result=await runTenderScan({workspaceId,settings,mode:"daily",now,loadFeeds});
    expect(rpc).toHaveBeenCalledExactlyOnceWith("claim_tender_open_nexus_daily",{p_workspace:workspaceId,p_run:"run"});
    expect(result.summary).toMatchObject({openNexusDaily:{state:"disabled"}});
    rpc.mockClear();service(true,rpc);
    await runTenderScan({workspaceId,settings,mode:"daily",now,loadFeeds});expect(rpc).not.toHaveBeenCalled();
    service(false,rpc);await runTenderScan({workspaceId,settings,mode:"manual",now,loadFeeds:async()=>{throw Error("fixture");}});expect(rpc).not.toHaveBeenCalled();
  });
  it("stores only the supplied read-only history snapshot after a normal daily claim, never on a manual or repeated run",async()=>{
    const snapshot={version:1 as const,asOf:now.toISOString(),days:[]};
    const db=service(false),loadNexusHistory=vi.fn(async()=>snapshot),loadFeeds=vi.fn(async()=>{throw Error("fixture");});
    const result=await runTenderScan({workspaceId,settings:emptyScanSettings(workspaceId),mode:"daily",now,loadFeeds,loadNexusHistory});
    expect(result.summary).toMatchObject({sourceHistoryNexus:snapshot});expect(db.updates).toMatchObject([{summary:{sourceHistoryNexus:snapshot}}]);expect(loadNexusHistory).toHaveBeenCalledTimes(1);
    service(true);await runTenderScan({workspaceId,settings:emptyScanSettings(workspaceId),mode:"daily",now,loadFeeds,loadNexusHistory});
    service(false);await runTenderScan({workspaceId,settings:emptyScanSettings(workspaceId),mode:"manual",now,loadFeeds,loadNexusHistory});expect(loadNexusHistory).toHaveBeenCalledTimes(1);
  });
  it("does not consume provider allowance on a duplicate daily run",async()=>{
    service(true);const loadFeeds=vi.fn();
    expect(await runTenderScan({workspaceId,settings:emptyScanSettings(workspaceId),mode:"daily",now,loadFeeds})).toMatchObject({status:"ok",deduplicated:true});
    expect(loadFeeds).not.toHaveBeenCalled();
  });
});
