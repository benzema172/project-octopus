import {beforeEach,expect,test,vi} from "vitest";
const mocks=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),discover:vi.fn(),preview:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:mocks.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mocks.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:mocks.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:mocks.from})}));
vi.mock("@/lib/tenders/plan-discovery",()=>({discoverOfficialPlans:mocks.discover,planSources:()=>[{id:"gmina",label:"Gmina",url:"https://bip.example/"}]}));
vi.mock("@/lib/tenders/official-plan",()=>({previewOfficialPlan:mocks.preview,OfficialPlanError:class extends Error{}}));
import {GET,POST} from "../app/api/company/tenders/plan-watch/discover/route";
const w="00000000-0000-4000-8000-000000000001",u="00000000-0000-4000-8000-000000000002",url="https://example.test/api/company/tenders/plan-watch/discover?workspaceId="+w;
const body={action:"preview",sourceId:"gmina",ref:"2026/BZP 00025184/11/P",revision:0};
const req=(data:unknown)=>new Request(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
beforeEach(()=>{vi.resetAllMocks();mocks.user.mockResolvedValue({id:u});mocks.member.mockResolvedValue("member");mocks.access.mockResolvedValue(true);});
test("auth and source allowlist prevent unapproved fetch or arbitrary URL",async()=>{
 mocks.user.mockResolvedValueOnce(null);expect((await GET(new Request(url))).status).toBe(401);
 mocks.access.mockResolvedValueOnce(false);expect((await POST(req({action:"scan"}))).status).toBe(403);
 expect((await POST(req({...body,sourceId:"https://evil.example/"}))).status).toBe(400);
 expect((await POST(req({...body,ref:"https://evil.example/"}))).status).toBe(400);
 expect((await POST(new Request(url,{method:"POST",headers:{origin:"https://elsewhere.test"}}))).status).toBe(403);
 expect(mocks.from).not.toHaveBeenCalled();expect(mocks.discover).not.toHaveBeenCalled();expect(mocks.preview).not.toHaveBeenCalled();
});
test("preview requires fresh exact match and revision, no writes even for new family",async()=>{
 const q={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};q.select.mockReturnValue(q);q.eq.mockReturnValue(q);mocks.from.mockReturnValue(q);
 expect((await POST(req({...body,revision:1}))).status).toBe(409);expect(mocks.discover).not.toHaveBeenCalled();
 mocks.discover.mockResolvedValue({candidates:[]});expect((await POST(req(body))).status).toBe(404);expect(mocks.preview).not.toHaveBeenCalled();
 mocks.discover.mockResolvedValue({candidates:[{ref:body.ref,evidence:"https://bip.example/"}]});mocks.preview.mockResolvedValue({ref:body.ref});
 expect(await (await POST(req(body))).json()).toMatchObject({revision:0,evidence:"https://bip.example/"});
 expect(q.eq).toHaveBeenCalledWith("workspace_id",w);expect(mocks.preview).toHaveBeenCalledWith([],body.ref,fetch,true);
});
