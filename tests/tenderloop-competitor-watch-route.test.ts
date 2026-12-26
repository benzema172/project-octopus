import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {organizationCandidates,organizationCandidateKey,appendOrganizationLink,type OrganizationBook} from "../lib/tenders/organization-register";
import {marketObservationId} from "../lib/tenders/market-observation";
import {COMPETITOR_WATCH_KIND} from "../lib/tenders/competitor-watch";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),eq:vi.fn(),is:vi.fn(),insert:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from})}));
import {GET,POST} from "../app/api/company/tenders/competitor-watch/route";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),w=id(1),actor=id(2),caseId=id(3),other=id(4),url="https://test.local/api/company/tenders/competitor-watch",source="https://platformazakupowa.pl/transakcja/123456",v="2026-12-12T10:00:00Z",open="2026-12-10T10:00:00Z",award="2026-12-15T10:00:00Z",now="2026-12-26T14:00:00Z";
const row={id:caseId,title:"Sieć",buyer:"Gmina",source_url:source,published_at:"2026-12-01T10:00:00Z",updated_at:v,offer_deadline:open,source_revision_published_at:null,work_location:"Wągrowiec",location_review_status:"located",location_review_source:"GUGiK PRNG",latitude:52.808,longitude:17.199,location_accuracy_km:0.1};
const opening={id:id(5),detail:{sourceUrl:source,publishedAt:open,offers:[{bidder:"A spółka",gross:1000}]}},selected={id:id(6),detail:{sourceUrl:source,publishedAt:award,outcome:"selected",bidder:"A spółka",gross:1000}};
function book(awards:typeof selected[]){
 let b:OrganizationBook={schema:1,events:[]};const candidates=organizationCandidates(row,[opening],awards).candidates;let n=20;
 for(const c of candidates.filter(c=>c.role!=="buyer"))b=appendOrganizationLink(b,{candidateKey:organizationCandidateKey(c),confirmed:true,identity:{name:c.name,nip:"1234567877",regon:null,sourceUrl:source,sourceDay:"2026-12-12",quote:c.name+"; NIP: 1234567877"}},candidates,id(n++),actor,v,"2026-12-12")!;
 return b;
}
let events:{id:string;actor_id:string;detail:unknown}[]=[],awards:typeof selected[]=[],registryBook:OrganizationBook,conflict=false;
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(v));vi.clearAllMocks();events=[];awards=[];registryBook=book([]);conflict=false;
 m.user.mockResolvedValue({id:actor});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);
 m.from.mockImplementation((table:string)=>{const filters:Record<string,unknown>={};const q={select:()=>q,eq:(k:string,x:unknown)=>{filters[k]=x;m.eq(k,x);return q;},is:(k:string,x:unknown)=>{filters[k]=x;m.is(k,x);return q;},not:()=>q,order:()=>q,
 limit:()=>{const data=table==="tender_cases"?[{...row,book:registryBook}]:filters.kind===COMPETITOR_WATCH_KIND?events.filter(e=>e.actor_id===filters.actor_id):filters.kind==="market_opening_logged"?[opening]:awards;return Promise.resolve({data,count:data.length,error:null});},
 maybeSingle:()=>Promise.resolve({data:filters.id===caseId?row:null,error:null}),
 insert:(e:{id:string;actor_id:string;detail:unknown})=>{m.insert(e);if(conflict||events.some(x=>x.id===e.id))return Promise.resolve({error:{code:"23505"}});events.push(e);return Promise.resolve({error:null});}};return q;});
});
afterEach(()=>vi.useRealTimers());
const get=()=>new Request(url+"?workspaceId="+w+"&catalog=1"),post=(revision:number,change:unknown,origin="https://test.local")=>new Request(url,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify({workspaceId:w,revision,change})});
test("private scoped subscription, new award acknowledgment and exact dedup, no cross-user leakage",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(get())).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(get())).status).toBe(403);
 const data=await (await GET(get())).json(),key=data.groups[0].key;expect(data).toMatchObject({revision:0,alerts:[]});
 expect((await POST(post(0,{action:"follow",key},"https://other.invalid"))).status).toBe(403);
 expect((await POST(post(0,{action:"follow",key}))).status).toBe(201);
 expect(m.insert.mock.calls[0][0]).toMatchObject({workspace_id:w,actor_id:actor,tender_id:null,kind:COMPETITOR_WATCH_KIND,id:marketObservationId(w,actor,COMPETITOR_WATCH_KIND,"1")});
 expect((await POST(post(0,{action:"follow",key}))).status).toBe(409);
 awards=[selected];registryBook=book(awards);vi.setSystemTime(new Date(now));
 const result=await (await GET(get())).json();expect(result.alerts).toHaveLength(1);
 const a=result.alerts[0];expect(a).toMatchObject({key,caseId,eventId:selected.id,gross:1000});
 expect((await POST(post(1,{action:"ack",key,caseId,eventId:id(999),publishedAt:award}))).status).toBe(409);
 expect((await POST(post(1,{action:"ack",key,caseId,eventId:a.eventId,publishedAt:a.publishedAt}))).status).toBe(201);
 expect(await (await GET(get())).json()).toMatchObject({revision:2,alerts:[],acknowledgedCount:1});
 m.user.mockResolvedValue({id:other});expect(await (await GET(get())).json()).toMatchObject({revision:0,watches:[],acknowledgedCount:0});
 expect(m.eq).toHaveBeenCalledWith("actor_id",actor);expect(m.eq).toHaveBeenCalledWith("actor_id",other);expect(m.eq).toHaveBeenCalledWith("workspace_id",w);expect(m.eq).toHaveBeenCalledWith("tender_id",caseId);expect(m.is).toHaveBeenCalledWith("tender_id",null);
});
test("concurrent deterministic revision conflict and invalid group never store",async()=>{
 const data=await (await GET(get())).json(),key=data.groups[0].key;
 expect((await POST(post(0,{action:"follow",key:'["legal","1234567883",null]'}))).status).toBe(409);
 expect(m.insert).not.toHaveBeenCalled();
 conflict=true;expect((await POST(post(0,{action:"follow",key}))).status).toBe(409);
 expect(events).toHaveLength(0);
});
