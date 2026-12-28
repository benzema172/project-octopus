import {beforeEach,expect,test,vi} from "vitest";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),eq:vi.fn(),order:vi.fn(),limit:vi.fn(),select:vi.fn(),neq:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from})}));
vi.mock("@/lib/tenders/policy",()=>import("../lib/tenders/policy"));
vi.mock("@/lib/tenders/rate-preview",()=>import("../lib/tenders/rate-preview"));
vi.mock("@/lib/tenders/rate-timeline",()=>import("../lib/tenders/rate-timeline"));
vi.mock("@/lib/tenders/rate-archive",()=>import("../lib/tenders/rate-archive"));
import {GET} from "../app/api/company/tenders/rate-preview/route";
const ws="10000000-0000-4000-8000-000000000001",t="10000000-0000-4000-8000-000000000003",url="https://test.local/api/company/tenders/rate-preview";
let status="detailed",total=1,rows:unknown[]=[],timelineRows:unknown[]=[];
beforeEach(()=>{vi.clearAllMocks();status="detailed";total=1;timelineRows=[];rows=[{id:"old",title:"Test",revisions:[{revision:2,created_at:"2025-01-01T00:00:00Z",labor_rate:30,rows:[{id:"r",label:"Ułożenie kostki brukowej",unit:"m2",quantity:20,pricing_state:"confirmed",price_reference:"Test",material:100,labor_hours:1,equipment:10,transport:5,disposal:2,other:3}]}]}];m.user.mockResolvedValue({id:"actor"});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);m.from.mockImplementation((table:string)=>{const q={select:(...x:unknown[])=>{m.select(...x);return q;},eq:(...x:unknown[])=>{m.eq(...x);return q;},neq:(...x:unknown[])=>{m.neq(...x);return q;},is:()=>q,order:(...x:unknown[])=>{m.order(...x);return q;},limit:(...x:unknown[])=>{m.limit(...x);return q;},maybeSingle:()=>Promise.resolve({data:{id:t,status},error:null}),then:(resolve:(x:unknown)=>void)=>resolve(table==="tender_events"?{data:[],count:0,error:null}:table==="tender_estimate_revisions"?{data:timelineRows,count:timelineRows.length,error:null}:{data:rows,count:total,error:null})};return q;});});
const get=()=>new Request(url+"?"+new URLSearchParams({workspaceId:ws,tenderId:t,label:"Układanie kostki brukowej",unit:"m²"}));
test("unauthenticated or unapproved case denied, only tenant-scoped latest revisions projected",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(get())).status).toBe(401);m.access.mockResolvedValueOnce(false);expect((await GET(get())).status).toBe(403);expect(m.from).not.toHaveBeenCalled();
 status="formal";expect((await GET(get())).status).toBe(409);status="detailed";
 const r=await GET(get());expect(r.status).toBe(200);const b=await r.json();expect(b.matches[0]).toMatchObject({direct:150,similarity:{kind:"similar"}});expect(b.totalCases).toBe(1);
 expect(m.eq).toHaveBeenCalledWith("workspace_id",ws);expect(m.eq).toHaveBeenCalledWith("revisions.workspace_id",ws);expect(m.neq).toHaveBeenCalledWith("id",t);expect(m.order).toHaveBeenCalledWith("revision",{referencedTable:"revisions",ascending:false});expect(m.limit).toHaveBeenCalledWith(1,{referencedTable:"revisions"});expect(m.select.mock.calls[2][0]).toContain("rows:snapshot->rows");
});
test("empty real catalogue and capped sample clear",async()=>{rows=[];total=0;expect(await (await GET(get())).json()).toMatchObject({matches:[],totalCases:0,partial:false});total=61;expect(await (await GET(get())).json()).toMatchObject({partial:true,totalCases:61});});

test("live catalogue exact current row timeline is separately tenant-scoped and preserves earlier revisions",async()=>{
 const saved={id:"r",label:"Układanie kostki brukowej",unit:"m2",quantity:20,pricing_state:"confirmed",price_reference:"Kalkulacja",material:100,labor_hours:1,equipment:10,transport:5,disposal:2,other:3};
 timelineRows=[{revision:2,created_at:"2025-01-02T00:00:00Z",labor_rate:30,rows:[{...saved,material:120}]},{revision:1,created_at:"2025-01-01T00:00:00Z",labor_rate:30,rows:[saved]}];
 const request=new Request(get().url+"&rowId=r");
 const b=await (await GET(request)).json();expect(b.timeline.entries.map((x:Record<string,unknown>)=>[x.revision,x.direct,x.deltaFromPrevious])).toEqual([[2,170,20],[1,150,null]]);
 expect(b.asOf).toBeTruthy();expect(m.eq).toHaveBeenCalledWith("workspace_id",ws);expect(m.eq).toHaveBeenCalledWith("tender_id",t);expect(m.limit).toHaveBeenCalledWith(8);
});
