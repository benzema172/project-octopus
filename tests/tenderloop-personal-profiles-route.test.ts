import {beforeEach,expect,test,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn(),eq:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from,rpc:m.rpc})}));
vi.mock("@/lib/tenders/personal-profiles",()=>import("../lib/tenders/personal-profiles"));
vi.mock("@/lib/tenders/tender-index",()=>import("../lib/tenders/tender-index"));
vi.mock("@/lib/tenders/wagrowiec-source-scope",()=>import("../lib/tenders/wagrowiec-source-scope"));
vi.mock("@/lib/tenders/policy",()=>import("../lib/tenders/policy"));
import {GET,POST} from "../app/api/company/tenders/personal-profiles/route";
const ws="10000000-0000-4000-8000-000000000001",user="10000000-0000-4000-8000-000000000002",url="https://test.local/api/company/tenders/personal-profiles";
const profile={id:ws,name:"Sanitarne",industries:["sanitary"],keywords:[]};
let stored:unknown=null;
const req=(body:unknown,origin="https://test.local")=>new Request(url,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();stored=null;m.user.mockResolvedValue({id:user});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);m.from.mockImplementation((table:string)=>{const q={select:()=>q,eq:(...args:unknown[])=>{m.eq(...args);return q;},maybeSingle:()=>Promise.resolve({data:table==="tender_settings"?{center_lat:52.808,center_lon:17.199,radius_km:75}:stored,error:null})};return q;});m.rpc.mockResolvedValue({data:{revision:1,profiles:[profile]},error:null});});
test("GET denies cross-workspace access before DB and reads only own profile, no scanner RPC on empty",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(new Request(url+"?workspaceId="+ws))).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(new Request(url+"?workspaceId="+ws))).status).toBe(403);
 expect(m.from).not.toHaveBeenCalled();expect(await (await GET(new Request(url+"?workspaceId="+ws))).json()).toEqual({state:{revision:0,profiles:[]},preview:null});
 expect(m.eq.mock.calls).toEqual([["workspace_id",ws],["user_id",user]]);expect(m.rpc).not.toHaveBeenCalled();
});
test("one read-only shared index query across profiles, capped to 60; partial shown accurately",async()=>{
 stored={revision:1,profiles:[profile]};
 m.rpc.mockResolvedValueOnce({data:{total:3,tenders:[{id:user,title:"Budowa sieci kanalizacji w Łeknie",work_location:"Łekno",status:"new",offer_deadline:"2099-01-01T10:00:00Z",location_bucket:"inside"}]},error:null});
 const r=await GET(new Request(url+"?workspaceId="+ws));expect(r.status).toBe(200);expect(await r.json()).toMatchObject({preview:{checked:1,total:3,truncated:true,radius:60,matches:[{id:ws,matchedCount:1}]}});
 expect(m.rpc).toHaveBeenCalledTimes(1);expect(m.rpc).toHaveBeenCalledWith("read_tender_index",expect.objectContaining({p_workspace:ws,p_radius:60,p_phase:"active",p_location:"local",p_deadline:"open"}));
});
test("rejects foreign origin, user-id injection, invalid profiles and conflicts; CAS scopes authenticated user",async()=>{
 expect((await POST(req({workspaceId:ws,revision:0,profiles:[profile]},"https://other.invalid"))).status).toBe(403);
 expect((await POST(req({workspaceId:ws,revision:0,profiles:[profile],userId:ws}))).status).toBe(400);
 expect((await POST(req({workspaceId:ws,revision:0,profiles:[{...profile,industries:["fake"]}]}))).status).toBe(400);
 expect(m.rpc).not.toHaveBeenCalled();
 expect((await POST(req({workspaceId:ws,revision:0,profiles:[profile]}))).status).toBe(200);
 expect(m.rpc).toHaveBeenCalledWith("save_tender_personal_profiles",{p_workspace:ws,p_user:user,p_expected_revision:0,p_profiles:[profile]});
 m.rpc.mockResolvedValueOnce({data:null,error:null});expect((await POST(req({workspaceId:ws,revision:0,profiles:[profile]}))).status).toBe(409);
});
test("advanced CPV rules use shared full index pages and never map rows without codes",async()=>{
 const advanced={...profile,rules:{scopeMode:"and",keywordMode:"or",cpvMode:"or",groups:[{label:"Sieci",codes:["4523"]}],excludeCpv:[],excludeKeywords:[]}};
 stored={revision:1,profiles:[advanced]};
 const r=(i:number)=>({id:`10000000-0000-4000-8000-${String(i).padStart(12,"0")}`,title:"Budowa sieci kanalizacji w Łeknie",work_location:"Łekno",status:"new",offer_deadline:"2099-01-01T10:00:00Z",location_bucket:"inside",source:"bzp",source_revision_published_at:null,original_cpv_codes:["45231300"],created_at:"2026-12-24T00:00:00Z"});
 m.rpc.mockResolvedValueOnce({data:{total:101,tenders:Array.from({length:101},(_,i)=>r(i+1))},error:null}).mockResolvedValueOnce({data:{total:101,tenders:[r(101)]},error:null});
 const result=await GET(new Request(url+"?workspaceId="+ws));expect(result.status).toBe(200);expect(await result.json()).toMatchObject({preview:{checked:101,total:101,truncated:false,matches:[{matchedCount:101,unknownCount:0}]}});expect(m.rpc).toHaveBeenCalledTimes(2);expect(m.rpc).toHaveBeenNthCalledWith(1,"read_tender_index",expect.objectContaining({p_map:false,p_limit:100,p_workspace:ws}));expect(m.rpc).toHaveBeenNthCalledWith(2,"read_tender_index",expect.objectContaining({p_after_id:r(100).id}));
});
