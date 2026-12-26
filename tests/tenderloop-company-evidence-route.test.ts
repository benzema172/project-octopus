import {beforeEach,expect,test,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn(),eq:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from,rpc:m.rpc})}));
vi.mock("@/lib/tenders/company-evidence",()=>import("../lib/tenders/company-evidence"));
import {GET,POST} from "../app/api/company/tenders/company-evidence/route";
const ws="10000000-0000-4000-8000-000000000001",user="10000000-0000-4000-8000-000000000002",url="https://test.local/api/company/tenders/company-evidence";
const record={id:ws,type:"insurance",title:"Polisa OC",issuer:"Ubezpieczyciel testowy",reference:"OC-1",scope:"Zakres robót budowlanych",issuedOn:"2026-01-02",validity:"dated",validUntil:"2027-01-02",valueNet:null,source:"Katalog polis",reviewed:false,archived:false};
const req=(body:unknown,origin="https://test.local")=>new Request(url,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
beforeEach(()=>{vi.clearAllMocks();m.user.mockResolvedValue({id:user});m.member.mockResolvedValue("admin");m.access.mockResolvedValue(true);m.from.mockImplementation(()=>{const q={select:()=>q,eq:(...args:unknown[])=>{m.eq(...args);return q;},maybeSingle:()=>Promise.resolve({data:null,error:null})};return q;});m.rpc.mockResolvedValue({data:{revision:1,records:[record]},error:null});});
test("read admin-only firm scope, reject unauthenticated and denied access before DB",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(new Request(url+"?workspaceId="+ws))).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(new Request(url+"?workspaceId="+ws))).status).toBe(403);
 expect(m.from).not.toHaveBeenCalled();expect(await (await GET(new Request(url+"?workspaceId="+ws))).json()).toEqual({state:{revision:0,records:[]}});
 expect(m.access).toHaveBeenLastCalledWith({workspaceId:ws,userId:user,domain:"investments",level:"admin",projectId:null});
 expect(m.eq.mock.calls).toEqual([["workspace_id",ws]]);
});
test("validate same-origin payload and CAS, no user ID injection",async()=>{
 expect((await POST(req({workspaceId:ws,revision:0,records:[record]},"https://other.invalid"))).status).toBe(403);
 expect((await POST(req({workspaceId:ws,revision:0,records:[record],actor:ws}))).status).toBe(400);
 expect((await POST(req({workspaceId:ws,revision:0,records:[{...record,validUntil:"2026-02-30"}]}))).status).toBe(400);
 expect((await POST(req({workspaceId:ws,revision:0,records:Array(1000).fill(record)}))).status).toBe(413);
 expect(m.rpc).not.toHaveBeenCalled();expect((await POST(req({workspaceId:ws,revision:0,records:[record]}))).status).toBe(200);
 expect(m.rpc).toHaveBeenCalledWith("save_tender_company_evidence",{p_workspace:ws,p_actor:user,p_expected_revision:0,p_records:[record]});
 m.rpc.mockResolvedValueOnce({data:null,error:null});expect((await POST(req({workspaceId:ws,revision:0,records:[record]}))).status).toBe(409);
});
test("reference work metadata remains admin-only and round-trips explicitly",async()=>{
 const enriched={...record,type:"reference",referenceWork:{workIdentifier:"Umowa X",completedOn:"2025-12-01",valueGross:123000,valuedScope:"Roboty ziemne"}};
 m.access.mockResolvedValueOnce(false);expect((await POST(req({workspaceId:ws,revision:0,records:[enriched]}))).status).toBe(403);expect(m.rpc).not.toHaveBeenCalled();
 expect((await POST(req({workspaceId:ws,revision:0,records:[{...enriched,referenceWork:{...enriched.referenceWork,completedOn:"2026-02-01"}}]}))).status).toBe(400);
 m.rpc.mockResolvedValueOnce({data:{revision:1,records:[enriched]},error:null});
 const response=await POST(req({workspaceId:ws,revision:0,records:[enriched]}));expect(response.status).toBe(200);expect(await response.json()).toEqual({state:{revision:1,records:[enriched]}});
 expect(m.rpc).toHaveBeenCalledWith("save_tender_company_evidence",{p_workspace:ws,p_actor:user,p_expected_revision:0,p_records:[enriched]});
});
