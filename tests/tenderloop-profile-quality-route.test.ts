import {beforeEach,expect,test,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),eq:vi.fn(),select:vi.fn(),inside:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from})}));
import {GET} from "../app/api/company/tenders/profile-quality/route";
const ws="10000000-0000-4000-8000-000000000001",user="10000000-0000-4000-8000-000000000002",id="10000000-0000-4000-8000-000000000003",eventId="10000000-0000-4000-8000-000000000004",url="https://test.local/api/company/tenders/profile-quality?workspaceId="+ws;
beforeEach(()=>{vi.clearAllMocks();m.user.mockResolvedValue({id:user});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);m.from.mockImplementation((table:string)=>{const q={select:(s:string)=>{m.select(s);return q;},eq:(k:string,v:string)=>{m.eq(table,k,v);return q;},in:(...args:unknown[])=>{m.inside(...args);return q;},order:()=>q,limit:()=>Promise.resolve({data:table==="tender_cases"?[{id,title:"Kanalizacja",status:"formal",source:"bzp",original_cpv_codes:["45232400"],source_revision_published_at:null}]:[{id:eventId,tender_id:id,from_status:"new",to_status:"formal",created_at:"2026-01-01T00:00:00Z"}],error:null})};return q;});});
test("private actor, workspace and bounded current evidence; no filter injection or unauthorized reads",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(new Request(url))).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(new Request(url))).status).toBe(403);
 expect((await GET(new Request(url+"&actor_id="+ws))).status).toBe(400);
 expect(m.from).not.toHaveBeenCalled();
 const r=await GET(new Request(url));expect(r.status).toBe(200);expect(await r.json()).toMatchObject({scope:user,history:{rows:[{eventId,id,kind:"accepted",codes:["45232400"]}]}});
 expect(m.eq).toHaveBeenCalledWith("tender_events","actor_id",user);
 expect(m.eq).toHaveBeenCalledWith("tender_cases","workspace_id",ws);expect(m.inside).toHaveBeenCalledWith("id",[id]);expect(m.select.mock.calls[0][0]).not.toMatch(/offer_record|receipt|,detail,/);
});
