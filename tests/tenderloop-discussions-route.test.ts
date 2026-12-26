import {beforeEach,expect,test,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from,rpc:m.rpc})}));
vi.mock("@/lib/tenders/discussions",()=>import("../lib/tenders/discussions"));
import {GET,POST} from "../app/api/company/tenders/discussions/route";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),w=id(1),t=id(2),u=id(3),other=id(4),note=id(5),root=id(6),url="https://test.local/api/company/tenders/discussions";
const input={id:note,visibility:"team",kind:"comment",parentId:null,body:"Uzgodnienie",mentions:[other]};
const raw={id:note,tender_id:t,author_id:u,scope_key:"team",parent_id:null,kind:"comment",body:"Uzgodnienie",mentions:[other],acknowledged_by:[],created_at:"2026-12-26T08:00:00Z"};
const req=(body:unknown,origin="https://test.local")=>new Request(url,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
function query(data:unknown,error:unknown=null){const q={select:vi.fn(),eq:vi.fn(),in:vi.fn(),or:vi.fn(),contains:vi.fn(),order:vi.fn(),insert:vi.fn(),limit:vi.fn().mockResolvedValue({data,error}),maybeSingle:vi.fn().mockResolvedValue({data,error}),single:vi.fn().mockResolvedValue({data,error})};for(const f of [q.select,q.eq,q.in,q.or,q.contains,q.order,q.insert])f.mockReturnValue(q);return q;}
beforeEach(()=>{vi.resetAllMocks();m.user.mockResolvedValue({id:u});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);m.from.mockImplementation(()=>{throw Error("unexpected query")});});
test("private read is actor-specific, never general row content, and wrong scope fails closed",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(new Request(url+"?workspaceId="+w+"&tenderId="+t+"&view=private"))).status).toBe(401);expect(m.from).not.toHaveBeenCalled();
 const q=query([{...raw,scope_key:u,mentions:[]}]);m.from.mockReturnValueOnce(query({id:t})).mockReturnValueOnce(q);
 const res=await GET(new Request(url+"?workspaceId="+w+"&tenderId="+t+"&view=private"));expect(res.status).toBe(200);expect(q.eq).toHaveBeenCalledWith("scope_key",u);expect(q.eq).toHaveBeenCalledWith("workspace_id",w);expect(q.eq).toHaveBeenCalledWith("tender_id",t);expect((await res.json()).items[0]).not.toHaveProperty("acknowledged_by");
 m.from.mockReturnValueOnce(query({id:t})).mockReturnValueOnce(query([raw]));expect((await GET(new Request(url+"?workspaceId="+w+"&tenderId="+t+"&view=private"))).status).toBe(500);
});
test("workspace mentions filter and own acknowledgment, no cross-site action",async()=>{
 const q=query([{...raw,author_id:other,mentions:[u]}]);m.from.mockReturnValueOnce(q).mockReturnValueOnce(query([{id:t,title:"Sprawa testowa"}]));
 const r=await GET(new Request(url+"?workspaceId="+w+"&view=mentions"));expect(r.status).toBe(200);expect(q.eq).toHaveBeenCalledWith("scope_key","team");expect(q.contains).toHaveBeenCalledWith("mentions",[u]);expect((await r.json()).items[0]).toMatchObject({tenderTitle:"Sprawa testowa",mentioned:true});
 expect((await POST(req({workspaceId:w,action:"ack",id:note},"https://other.invalid"))).status).toBe(403);
 m.rpc.mockResolvedValueOnce({data:true,error:null});expect((await POST(req({workspaceId:w,action:"ack",id:note}))).status).toBe(200);expect(m.rpc).toHaveBeenCalledWith("ack_tender_discussion",{p_workspace:w,p_id:note,p_actor:u});
});
test("requires active eligible member, correct thread scope, immutable actor and idempotent retry",async()=>{
 const body={workspaceId:w,tenderId:t,action:"add",entry:input};
 m.access.mockResolvedValueOnce(false);expect((await POST(req(body))).status).toBe(403);
 m.from.mockReturnValueOnce(query({id:t})).mockReturnValueOnce(query([]));expect((await POST(req(body))).status).toBe(403);
 const parent=query(null);m.from.mockReturnValueOnce(query({id:t})).mockReturnValueOnce(parent);expect((await POST(req({...body,entry:{...input,parentId:root}}))).status).toBe(409);expect(parent.eq).toHaveBeenCalledWith("scope_key","team");
 const save=query(raw);m.from.mockReturnValueOnce(query({id:t})).mockReturnValueOnce(query([{user_id:other,role:"member"}])).mockReturnValueOnce(save);
 expect((await POST(req(body))).status).toBe(201);expect(save.insert).toHaveBeenCalledWith(expect.objectContaining({workspace_id:w,tender_id:t,author_id:u,scope_key:"team",mentions:[other]}));
 m.from.mockReturnValueOnce(query({id:t})).mockReturnValueOnce(query([{user_id:other,role:"member"}])).mockReturnValueOnce(query(null,{code:"23505"})).mockReturnValueOnce(query(raw));
 expect((await POST(req(body))).status).toBe(200);
 expect((await POST(req({...body,entry:{...input,visibility:"private"}}))).status).toBe(400);
});
