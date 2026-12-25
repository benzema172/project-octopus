import {beforeEach,expect,test,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn(),eq:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from,rpc:m.rpc})}));
import {GET,POST} from "../app/api/company/tenders/favorite-filters/route";
const ws="10000000-0000-4000-8000-000000000001",user="10000000-0000-4000-8000-000000000002",url="https://test.local/api/company/tenders/favorite-filters";
const profile={id:ws,name:"Sanitarne",criteria:{phase:"active",deadline:"open",location:"local",q:"",radius:60,cpv:"45",wadium:"zero"}};
let stored:unknown=null;
const req=(body:unknown,origin="https://test.local")=>new Request(url,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();stored=null;m.user.mockResolvedValue({id:user});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);m.from.mockImplementation((table:string)=>{const q={select:()=>q,eq:(...args:unknown[])=>{m.eq(...args);return q;},maybeSingle:()=>Promise.resolve({data:table==="tender_settings"?{center_lat:52.808,center_lon:17.199,radius_km:75}:stored,error:null})};return q;});m.rpc.mockResolvedValue({data:{revision:1,filters:[profile]},error:null});});
test("GET denies cross-workspace access before DB and reads only own profile, no scanner RPC on empty",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(new Request(url+"?workspaceId="+ws))).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(new Request(url+"?workspaceId="+ws))).status).toBe(403);
 expect(m.from).not.toHaveBeenCalled();expect(await (await GET(new Request(url+"?workspaceId="+ws))).json()).toEqual({state:{revision:0,filters:[]}});
 expect(m.eq.mock.calls).toEqual([["workspace_id",ws],["user_id",user]]);expect(m.rpc).not.toHaveBeenCalled();
});
test("rejects foreign origin, user-id injection, invalid filters and conflicts; CAS scopes authenticated user",async()=>{
 expect((await POST(req({workspaceId:ws,revision:0,filters:[profile]},"https://other.invalid"))).status).toBe(403);
 expect((await POST(req({workspaceId:ws,revision:0,filters:[profile],userId:ws}))).status).toBe(400);
 expect((await POST(req({workspaceId:ws,revision:0,filters:[{...profile,criteria:{...profile.criteria,wadium:"fake"}}]}))).status).toBe(400);
 expect(m.rpc).not.toHaveBeenCalled();
 expect((await POST(req({workspaceId:ws,revision:0,filters:[profile]}))).status).toBe(200);
 expect(m.rpc).toHaveBeenCalledWith("save_tender_favorite_filters",{p_workspace:ws,p_user:user,p_expected_revision:0,p_filters:[profile]});
 m.rpc.mockResolvedValueOnce({data:null,error:null});expect((await POST(req({workspaceId:ws,revision:0,filters:[profile]}))).status).toBe(409);
});
