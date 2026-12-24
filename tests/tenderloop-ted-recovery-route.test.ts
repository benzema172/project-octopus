import {beforeEach,expect,it,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn(),fetch:vi.fn(),prepare:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from,rpc:m.rpc})}));
vi.mock("@/lib/tenders/ted-recovery",async()=>({...await vi.importActual<typeof import("../lib/tenders/ted-recovery")>("../lib/tenders/ted-recovery"),fetchRecoveryXml:m.fetch,prepareTedRecovery:m.prepare}));
import {POST} from "../app/api/company/tenders/ted-recovery/route";
const ws="10000000-0000-4000-8000-000000000001",actor="10000000-0000-4000-8000-000000000002",digest="a".repeat(64),version="2026-12-24T10:00:00Z";
const request=(body:unknown,origin="https://test.local")=>new Request("https://test.local/api/company/tenders/ted-recovery?workspaceId="+ws,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
const base={originalId:"1234-2026",changeId:"1235-2026"};
let existing:unknown[]=[],deferred:unknown[]=[];
beforeEach(()=>{
 vi.clearAllMocks();existing=[];deferred=[];
 m.user.mockResolvedValue({id:actor});m.member.mockResolvedValue("admin");m.access.mockResolvedValue(true);m.fetch.mockResolvedValue({});
 m.prepare.mockReturnValue({original:{procedure:"bf74fb1b-b9d6-4986-b927-c070829cff32"},digest,settingsVersion:version,data:{external_id:"1234-2026"}});
 m.from.mockImplementation((table:string)=>{const chain={select:()=>chain,eq:()=>chain,or:()=>chain,limit:()=>Promise.resolve({data:table==="tender_cases"?existing:deferred,error:null}),maybeSingle:()=>Promise.resolve({data:{enabled:true,sources:["ted"]},error:null})};return chain;});
 m.rpc.mockResolvedValue({data:{state:"created",id:"case-id",offer_deadline:"2027-01-05T08:00:00Z"},error:null});
});
it("denies missing session, cross-origin and invalid source IDs before any requested XML",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await POST(request({...base,action:"preview"}))).status).toBe(401);
 expect((await POST(request({...base,action:"preview"},"https://other.invalid"))).status).toBe(403);
 expect((await POST(request({action:"preview",originalId:"https://evil.invalid"}))).status).toBe(400);
 m.access.mockResolvedValueOnce(false);expect((await POST(request({...base,action:"preview"}))).status).toBe(403);
 expect(m.fetch).not.toHaveBeenCalled();expect(m.rpc).not.toHaveBeenCalled();
});
it("preview exact source pair, no write, no internal data payload",async()=>{
 const r=await POST(request({...base,action:"preview"}));expect(r.status).toBe(200);
 expect(await r.json()).toMatchObject({status:"ready",digest});expect(m.fetch.mock.calls).toEqual([["1234-2026"],["1235-2026"]]);expect(m.rpc).not.toHaveBeenCalled();
});
it("blocks unconfirmed and changed digest; only exact confirmed version reaches the guarded RPC",async()=>{
 expect((await POST(request({...base,action:"admit",digest}))).status).toBe(400);
 expect(m.fetch).not.toHaveBeenCalled();
 expect((await POST(request({...base,action:"admit",digest:"b".repeat(64),confirmed:true}))).status).toBe(409);
 expect(m.rpc).not.toHaveBeenCalled();
 expect((await POST(request({...base,action:"admit",digest,confirmed:true}))).status).toBe(201);
 expect(m.rpc).toHaveBeenCalledOnce();expect(m.rpc.mock.calls[0][0]).toBe("admit_ted_recovery");expect(m.rpc.mock.calls[0][1]).toMatchObject({p_workspace_id:ws,p_actor_id:actor,p_settings_version:version,p_data:{external_id:"1234-2026"}});
});
it("existing case or deferred source is not overwritten",async()=>{
 existing=[{id:"old"}];expect((await (await POST(request({...base,action:"preview"}))).json()).status).toBe("existing");
 expect((await POST(request({...base,action:"admit",digest,confirmed:true}))).status).toBe(409);
 existing=[];deferred=[{external_id:"1234-2026"}];expect((await (await POST(request({...base,action:"preview"}))).json()).status).toBe("deferred");
 expect(m.rpc).not.toHaveBeenCalled();
});
