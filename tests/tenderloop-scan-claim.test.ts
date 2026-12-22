import { describe, expect, it, vi } from "vitest";
const mock=vi.hoisted(()=>({service:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:mock.service}));
import { emptyScanSettings, runTenderScan } from "../lib/tenders/run-scan";
const workspaceId="10000000-0000-4000-8000-000000000001";
const now=new Date("2026-12-22T20:01:00Z");
function service(duplicate:boolean){
  const claims:unknown[]=[];const updates:unknown[]=[];
  const from=vi.fn(()=>({
    insert:(row:unknown)=>{claims.push(row);return {select:()=>({single:async()=>duplicate?{error:{code:"23505"}}:{error:null,data:{id:"run"}}})};},
    select:()=>{const q={eq:()=>q,maybeSingle:async()=>({data:{status:"ok",summary:{created:1}},error:null})};return q;},
    update:(row:unknown)=>{updates.push(row);const q={eq:()=>q,then:(resolve:(value:unknown)=>void)=>resolve({error:null})};return q;}
  }));
  mock.service.mockReturnValue({from});return {claims,updates};
}
describe("daily scan claim before shared feed",()=>{
  it("records a feed failure after claiming the Warsaw date",async()=>{
    const db=service(false);
    const loadFeeds=vi.fn(async()=>{expect(db.claims).toEqual([{workspace_id:workspaceId,run_key:"daily:2026-12-22",status:"running"}]);throw new Error("synthetic provider failure");});
    const result=await runTenderScan({workspaceId,settings:emptyScanSettings(workspaceId),mode:"daily",now,loadFeeds});
    expect(result.status).toBe("error");expect(db.updates).toMatchObject([{status:"error",summary:{sources:[],created:0}}]);
  });
  it("does not consume provider allowance on a duplicate daily run",async()=>{
    service(true);const loadFeeds=vi.fn();
    expect(await runTenderScan({workspaceId,settings:emptyScanSettings(workspaceId),mode:"daily",now,loadFeeds})).toMatchObject({status:"ok",deduplicated:true});
    expect(loadFeeds).not.toHaveBeenCalled();
  });
});
