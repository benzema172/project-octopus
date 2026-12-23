import {beforeEach,expect,test,vi} from "vitest";
const mocks=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn(),preview:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:mocks.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mocks.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:mocks.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:mocks.from,rpc:mocks.rpc})}));
vi.mock("@/lib/tenders/official-plan",()=>({previewOfficialPlan:mocks.preview,OfficialPlanError:class extends Error{}}));
import {POST} from "../app/api/company/tenders/plan-watch/preview/route";
const w="00000000-0000-4000-8000-000000000001",u="00000000-0000-4000-8000-000000000002",url="https://example.test/api/company/tenders/plan-watch/preview?workspaceId="+w;
const body={revision:1,ref:"2026/BZP 00025184/11/P"};
const req=(data:unknown)=>new Request(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
beforeEach(()=>{vi.resetAllMocks();mocks.user.mockResolvedValue({id:u});mocks.member.mockResolvedValue("member");mocks.access.mockResolvedValue(true);});
test("reject cross-origin, unauthenticated, denied member and oversize before fetch",async()=>{
 expect((await POST(new Request(url,{method:"POST",headers:{Origin:"https://other.example"}}))).status).toBe(403);
 mocks.user.mockResolvedValueOnce(null);expect((await POST(req(body))).status).toBe(401);
 mocks.access.mockResolvedValueOnce(false);expect((await POST(req(body))).status).toBe(403);
 expect((await POST(req({...body,ref:"x".repeat(2200)}))).status).toBe(413);
 expect(mocks.from).not.toHaveBeenCalled();expect(mocks.preview).not.toHaveBeenCalled();expect(mocks.rpc).not.toHaveBeenCalled();
});
test("scoped read, reject stale revision, read-only preview",async()=>{
 const obs=[{family:"2026/BZP 00025184",version:10}],q={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{revision:1,observations:obs},error:null})};q.select.mockReturnValue(q);q.eq.mockReturnValue(q);mocks.from.mockReturnValue(q);
 expect((await POST(req({...body,revision:2}))).status).toBe(409);expect(mocks.preview).not.toHaveBeenCalled();
 mocks.preview.mockResolvedValue({ref:body.ref,count:2});const r=await POST(req(body));expect(r.status).toBe(200);expect(await r.json()).toMatchObject({revision:1,count:2});
 expect(q.eq).toHaveBeenCalledWith("workspace_id",w);expect(mocks.access).toHaveBeenCalledWith(expect.objectContaining({workspaceId:w,level:"read",projectId:null}));
 expect(mocks.preview).toHaveBeenCalledWith(obs,body.ref);expect(mocks.rpc).not.toHaveBeenCalled();
});
