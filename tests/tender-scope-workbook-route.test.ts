import {beforeEach,expect,it,vi} from "vitest";
import {utils,write} from "xlsx";
import {POST} from "../app/api/company/tenders/scope-preview/route";
const mock=vi.hoisted(()=>({user:vi.fn(),membership:vi.fn(),access:vi.fn(),from:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:mock.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mock.membership}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:mock.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:mock.from})}));
const workspaceId="a0000000-0000-4000-8000-000000000001",tenderId="b0000000-0000-4000-8000-000000000001";
const path="https://test.local/api/company/tenders/scope-preview?"+new URLSearchParams({workspaceId,tenderId,fileName:"P.xlsx",sheet:"PR",first:"1",last:"1",description:"B",unit:"C",quantity:"D",reference:"A"});
const book=utils.book_new();utils.book_append_sheet(book,utils.aoa_to_sheet([["1","Rura","m",8]]),"PR");
const req=(origin="https://test.local")=>new Request(path,{method:"POST",headers:{"content-type":"application/octet-stream",origin},body:write(book,{bookType:"xlsx",type:"buffer"})});
beforeEach(()=>{vi.clearAllMocks();mock.user.mockResolvedValue({id:"Actor"});mock.membership.mockResolvedValue("owner");mock.access.mockResolvedValue(true);});
it("requires auth, write scope and same origin before loading workbook",async()=>{
 mock.user.mockResolvedValueOnce(null);expect((await POST(req())).status).toBe(401);
 mock.access.mockResolvedValueOnce(false);expect((await POST(req())).status).toBe(403);
 expect((await POST(req("https://outside.test"))).status).toBe(403);
 expect(mock.from).not.toHaveBeenCalled();
});
it("scopes tender to company, verifies read-only preview and denies missing item",async()=>{
 const q={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{id:tenderId},error:null})};q.select.mockReturnValue(q);q.eq.mockReturnValue(q);mock.from.mockReturnValue(q);
 expect((await POST(req())).status).toBe(404);
 const result=await POST(req());expect(result.status).toBe(200);
 expect(await result.json()).toMatchObject({rows:[{label:"Rura",unit:"m",quantity:8}]});
 expect(q.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(q.eq).toHaveBeenCalledWith("id",tenderId);expect(mock.access).toHaveBeenCalledWith({workspaceId,userId:"Actor",domain:"investments",level:"write"});
});
