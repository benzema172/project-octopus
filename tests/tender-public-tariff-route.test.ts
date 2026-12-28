import {beforeEach,expect,it,vi} from "vitest";
import {PUBLIC_TARIFF_KIND} from "../lib/tenders/public-tariff-catalog";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),eq:vi.fn(),insert:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from})}));
vi.mock("@/lib/tenders/public-tariff-catalog",()=>import("../lib/tenders/public-tariff-catalog"));
vi.mock("@/lib/tenders/market-observation",()=>import("../lib/tenders/market-observation"));
import {GET,POST} from "../app/api/company/tenders/public-tariffs/route";
const w="10000000-0000-4000-8000-000000000001",url="https://test.local/api/company/tenders/public-tariffs",rate={provider:"MSOK",facility:"Toniszewo",code:"17 05 04",description:"Gleba i ziemia",unit:"t",netPln:50,effectiveDate:"2027-01-01",checkedDate:"2026-12-28",sourceUrl:"https://www.msok.pl/photos/cennik.pdf",sourceSha256:"b".repeat(64),page:1,condition:"Publiczna stawka, przyjęcie niepotwierdzone"};
let data:Array<{id:string;detail:unknown}>=[];
beforeEach(()=>{data=[];vi.clearAllMocks();m.user.mockResolvedValue({id:"actor"});m.member.mockResolvedValue("admin");m.access.mockResolvedValue(true);m.from.mockImplementation(()=>{const q={select:()=>q,eq:(...x:unknown[])=>{m.eq(...x);return q;},is:()=>q,order:()=>q,limit:()=>q,then:(resolve:(x:unknown)=>void)=>resolve({data,count:data.length,error:null}),insert:(x:typeof data)=>{m.insert(x);data.push(...x);return Promise.resolve({error:null});}};return q;});});
const post=(observations:unknown,confirmed=true)=>new Request(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspaceId:w,observations,confirmed})});
it("denies unauthenticated and nonadmin writes, only authorized workspace event",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(new Request(url+"?workspaceId="+w))).status).toBe(401);
 m.member.mockResolvedValueOnce("member");expect((await POST(post([rate]))).status).toBe(403);
 expect(m.insert).not.toHaveBeenCalled();expect((await POST(post([rate],false))).status).toBe(400);
 expect((await (await POST(post([rate]))).json())).toMatchObject({saved:1,duplicate:0});expect(m.insert.mock.calls[0][0][0]).toMatchObject({workspace_id:w,tender_id:null,actor_id:"actor",kind:PUBLIC_TARIFF_KIND});
 expect(m.access).toHaveBeenCalledWith({workspaceId:w,userId:"actor",domain:"investments",level:"admin",projectId:null});
});
it("duplicate idempotent and changed contradictory observation never overwrites",async()=>{
 expect((await POST(post([rate]))).status).toBe(200);
 expect(await (await POST(post([rate]))).json()).toMatchObject({saved:0,duplicate:1});
 expect((await POST(post([{...rate,netPln:60}]))).status).toBe(409);
 expect(data).toHaveLength(1);
 const r=await (await GET(new Request(url+"?workspaceId="+w))).json();expect(r.records).toBe(1);expect(r.groups[0].future[0]).toMatchObject({netPln:50,effectiveDate:"2027-01-01"});
});
