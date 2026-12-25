import {beforeEach,expect,test,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from,rpc:m.rpc})}));
vi.mock("@/lib/tenders/source-history",()=>import("../lib/tenders/source-history"));
import {GET} from "../app/api/company/tenders/source-history/route";
const id="00000000-0000-4000-8000-000000000001",url="https://example.test/api/company/tenders/source-history?workspaceId="+id;
beforeEach(()=>{vi.clearAllMocks();m.user.mockResolvedValue({id:"user"});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);});
test("authorization and bounded projections; failed CSV cache read doesn't erase daily evidence",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(new Request(url))).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(new Request(url))).status).toBe(403);
 expect((await GET(new Request(url+"&days=300"))).status).toBe(400);expect((await GET(new Request(url+"&days=30&days=90"))).status).toBe(400);
 expect(m.from).not.toHaveBeenCalled();expect(m.rpc).not.toHaveBeenCalled();
 const q={select:vi.fn(),eq:vi.fn(),like:vi.fn(),gte:vi.fn(),order:vi.fn(),limit:vi.fn().mockResolvedValue({data:[],error:null})};for(const k of ["select","eq","like","gte","order"] as const)q[k].mockReturnValue(q);
 m.from.mockReturnValue(q);m.rpc.mockResolvedValue({error:{message:"secret"},data:null});
 const r=await GET(new Request(url+"&days=90"));expect(r.status).toBe(200);const h=(await r.json()).history;expect(h.entries).toHaveLength(90);expect(h.liveNexusAvailable).toBe(false);expect(q.eq).toHaveBeenCalledWith("workspace_id",id);expect(q.like).toHaveBeenCalledWith("run_key","daily:%");expect(q.limit).toHaveBeenCalledWith(91);expect(m.rpc).toHaveBeenCalledWith("tender_open_nexus_coverage",{p_hours:336});expect(JSON.stringify(h)).not.toContain("secret");
});
