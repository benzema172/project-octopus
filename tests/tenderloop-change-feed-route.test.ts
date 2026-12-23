import {beforeEach,expect,it,vi} from "vitest";
import {GET} from "../app/api/company/tenders/change-feed/route";
const mock=vi.hoisted(()=>({user:vi.fn(),role:vi.fn(),access:vi.fn(),from:vi.fn(),service:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:mock.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mock.role}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:mock.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:mock.service}));
vi.mock("@/lib/tenders/change-feed",()=>import("../lib/tenders/change-feed"));
const ws="00000000-0000-4000-8000-000000000001",tender="00000000-0000-4000-8000-000000000002",evt="00000000-0000-4000-8000-000000000003";
const request=()=>new Request("https://test.local/api/company/tenders/change-feed?workspaceId="+ws);
function query(data:unknown){
 const q={select:vi.fn(),eq:vi.fn(),in:vi.fn(),order:vi.fn(),limit:vi.fn(),maybeSingle:vi.fn(),then:vi.fn()};
 for(const fn of [q.select,q.eq,q.in,q.order,q.limit])fn.mockReturnValue(q);
 q.maybeSingle.mockResolvedValue({data,error:null});
 q.then.mockImplementation(resolve=>Promise.resolve({data,error:null}).then(resolve));
 return q;
}
beforeEach(()=>{vi.clearAllMocks();mock.user.mockResolvedValue({id:"staff"});mock.role.mockResolvedValue("member");mock.access.mockResolvedValue(true);mock.service.mockReturnValue({from:mock.from});});
it("auth and workspace membership stop before service data access",async()=>{
 mock.user.mockResolvedValueOnce(null);expect((await GET(request())).status).toBe(401);
 mock.role.mockResolvedValueOnce(null);expect((await GET(request())).status).toBe(403);
 mock.access.mockResolvedValueOnce(false);expect((await GET(request())).status).toBe(403);
 expect(mock.service).not.toHaveBeenCalled();
});
it("each query scoped to same workspace and returns only matching case",async()=>{
 const events=query([{id:evt,tender_id:tender,kind:"clarification_logged",created_at:"2026-12-23",detail:{title:"A"}}]),cases=query([{id:tender,title:"Łekno",status:"observed"}]),resolved=query([{tender_id:tender,detail:{event_id:evt}}]),scan=query({status:"ok",created_at:"2026-12-22"});
 mock.from.mockImplementationOnce(()=>events).mockImplementationOnce(()=>cases).mockImplementationOnce(()=>resolved).mockImplementationOnce(()=>scan);
 const res=await GET(request());expect(res.status).toBe(200);
 expect((await res.json()).feed.rows[0]).toMatchObject({caseId:tender,action:"resolved"});
 for(const q of [events,cases,resolved,scan])expect(q.eq).toHaveBeenCalledWith("workspace_id",ws);
 expect(cases.in).toHaveBeenCalledWith("id",[tender]);expect(resolved.in).toHaveBeenCalledWith("detail->>event_id",[evt]);
});
