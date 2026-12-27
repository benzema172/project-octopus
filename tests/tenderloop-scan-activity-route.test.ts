import {beforeEach,describe,it,expect,vi} from "vitest";
const mock=vi.hoisted(()=>({user:vi.fn(),role:vi.fn(),access:vi.fn(),service:vi.fn(),from:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:mock.user}));vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mock.role}));vi.mock("@/lib/authorization",()=>({hasDomainAccess:mock.access}));vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:mock.service}));
vi.mock("@/lib/tenders/scan-activity",()=>import("../lib/tenders/scan-activity"));
import {GET} from "../app/api/company/tenders/scan-activity/route";
const wid="00000000-0000-4000-8000-000000000001",url="https://example.test/api/company/tenders/scan-activity?workspaceId="+wid;
beforeEach(()=>{vi.resetAllMocks();mock.user.mockResolvedValue({id:"actor"});mock.role.mockResolvedValue("member");mock.access.mockResolvedValue(true);mock.service.mockReturnValue({from:mock.from});});
function query(data:unknown,error:unknown=null){const q={select:vi.fn(),eq:vi.fn(),order:vi.fn(),limit:vi.fn().mockResolvedValue({data,error})};q.select.mockReturnValue(q);q.eq.mockReturnValue(q);q.order.mockReturnValue(q);mock.from.mockReturnValue(q);return q;}
describe("scoped read-only activity",()=>{
 it("rejects invalid workspace, auth and domain permissions before DB",async()=>{expect((await GET(new Request(url+"&workspaceId="+wid))).status).toBe(400);mock.user.mockResolvedValue(null);expect((await GET(new Request(url))).status).toBe(401);mock.user.mockResolvedValue({id:"actor"});mock.access.mockResolvedValue(false);expect((await GET(new Request(url))).status).toBe(403);expect(mock.service).not.toHaveBeenCalled();});
 it("reads only metadata with no-store and exact workspace",async()=>{const q=query([{run_key:"daily:2026-12-27",status:"running",created_at:new Date(Date.now()-1000).toISOString(),finished_at:null,summary:{private:"must not leak"}}]);const r=await GET(new Request(url));expect(r.status).toBe(200);expect(r.headers.get("cache-control")).toBe("no-store");expect(q.select).toHaveBeenCalledWith("run_key,status,created_at,finished_at");expect(q.eq).toHaveBeenCalledWith("workspace_id",wid);expect(q.limit).toHaveBeenCalledWith(20);const b=await r.json();expect(b.activity).toMatchObject({state:"running",mode:"dzienny",last:null});expect(JSON.stringify(b)).not.toContain("private");});
 it("reports DB failure rather than idle or fake progress",async()=>{query(null,{message:"down"});expect((await GET(new Request(url))).status).toBe(503);});
});
