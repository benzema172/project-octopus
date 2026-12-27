import {beforeEach,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
vi.mock("@/lib/tenders/tender-value-enrichment",()=>import("../lib/tenders/tender-value-enrichment"));
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),rpc:vi.fn(),draft:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from,rpc:m.rpc})}));
vi.mock("@/lib/tenders/bzp-recovery-live",async()=>({...await vi.importActual<typeof import("../lib/tenders/bzp-recovery-live")>("../lib/tenders/bzp-recovery-live"),fetchExactBzpDraft:m.draft}));
import {POST} from "../app/api/company/tenders/bzp-recovery/route";
const ws="10000000-0000-4000-8000-000000000001",actor="10000000-0000-4000-8000-000000000002",digest="a".repeat(64),version="2026-12-24T10:00:00Z";
const request=(body:unknown,origin="https://test.local")=>new Request("https://test.local/api/company/tenders/bzp-recovery?workspaceId="+ws,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)});
const selection={original:{number:"2025/BZP 00582494/01",day:"2025-12-07"},changes:[]};
let existing:unknown[]=[],deferred:unknown[]=[];
beforeEach(()=>{
 vi.clearAllMocks();existing=[];deferred=[];
 m.user.mockResolvedValue({id:actor});m.member.mockResolvedValue("admin");m.access.mockResolvedValue(true);
 m.draft.mockResolvedValue({original:{id:selection.original.number,reference:"ocds-148610-281d4877-5efb-4426-9478-aa9b68e03498",historicalDeadline:"2026-12-22T08:00:00Z"},digest,settingsVersion:version,effectiveDeadline:"2027-01-05T08:00:00Z",revisions:[]});
 m.from.mockImplementation((table:string)=>{const chain={select:()=>chain,eq:()=>chain,limit:()=>Promise.resolve({data:table==="tender_cases"?existing:deferred,error:null}),maybeSingle:()=>Promise.resolve({data:{enabled:true,sources:["bzp"]},error:null})};return chain;});
 m.rpc.mockImplementation(async(name:string)=>({data:name==="claim_bzp_exact_recovery"?{state:"claimed"}:{state:"created",id:"case-id",offer_deadline:"2027-01-05T08:00:00Z"},error:null}));
});
it("denies missing session, cross-origin and invalid source IDs before claiming or requesting",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await POST(request({selection,action:"preview"}))).status).toBe(401);
 expect((await POST(request({selection,action:"preview"},"https://other.invalid"))).status).toBe(403);
 expect((await POST(request({action:"preview",selection:{original:{number:"https://evil.invalid",day:"2025-12-07"},changes:[]}}))).status).toBe(400);
 m.access.mockResolvedValueOnce(false);expect((await POST(request({selection,action:"preview"}))).status).toBe(403);
 expect(m.draft).not.toHaveBeenCalled();expect(m.rpc).not.toHaveBeenCalled();
});
it("budgets every exact source preview and refuses cooldown before provider access",async()=>{
 m.rpc.mockResolvedValueOnce({data:{state:"cooldown"},error:null});
 const blocked=await POST(request({selection,action:"preview"}));expect(blocked.status).toBe(429);expect(blocked.headers.get("Retry-After")).toBe("60");expect(m.draft).not.toHaveBeenCalled();
 const r=await POST(request({selection,action:"preview"}));expect(r.status).toBe(200);expect(await r.json()).toMatchObject({status:"ready",digest});
 expect(m.rpc.mock.calls.map(x=>x[0])).toEqual(["claim_bzp_exact_recovery","claim_bzp_exact_recovery"]);
});
it("only explicit confirmed digest reaches atomic admission and existing/deferred cases stay unchanged",async()=>{
 expect((await POST(request({selection,action:"admit",digest}))).status).toBe(400);expect(m.draft).not.toHaveBeenCalled();
 expect((await POST(request({selection,action:"admit",digest:"b".repeat(64),confirmed:true}))).status).toBe(409);
 existing=[{id:"old"}];expect((await POST(request({selection,action:"admit",digest,confirmed:true}))).status).toBe(409);
 existing=[];deferred=[{external_id:selection.original.number}];expect((await POST(request({selection,action:"admit",digest,confirmed:true}))).status).toBe(409);
 deferred=[];expect((await POST(request({selection,action:"admit",digest,confirmed:true}))).status).toBe(201);
 const admissions=m.rpc.mock.calls.filter(x=>x[0]==="admit_bzp_recovery");expect(admissions).toHaveLength(1);
 expect(admissions[0][1]).toMatchObject({p_workspace_id:ws,p_actor_id:actor,p_settings_version:version,p_data:{external_id:selection.original.number,effective_deadline:"2027-01-05T08:00:00Z"}});
});

it('retains the exact plan-reference proof on a recovered case, and reports a partial proof separately from committed admission',async()=>{
 const plan={ref:'2025/BZP 00625923/07/P',positions:['1.1.2'],positionsIncomplete:false,positionTitle:'Budowa boiska'};
 const fixture={original:{id:selection.original.number,reference:'ocds-148610-281d4877-5efb-4426-9478-aa9b68e03498',historicalDeadline:'2026-12-22T08:00:00Z',title:'Budowa boiska – poprawa warunków',buyer:'Gmina Test',sourceUrl:'https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/11111111-2222-3333-4444-555555555555',publishedAt:'2025-12-07T10:00:00Z',sha256:'b'.repeat(64)},digest,settingsVersion:version,effectiveDeadline:'2027-01-05T08:00:00Z',revisions:[],facts:{officialValue:null,plan}};
 const insert=vi.fn().mockResolvedValueOnce({error:null}).mockResolvedValueOnce({error:new Error('unavailable')});
 const prior=m.from.getMockImplementation()!;m.from.mockImplementation(table=>table==='tender_events'?{insert}:prior(table));m.draft.mockResolvedValue(fixture);
 const response=await POST(request({selection,action:'admit',digest,confirmed:true}));expect(response.status).toBe(201);expect(await response.json()).toMatchObject({ok:true,id:'case-id',factEvidenceStatus:'saved'});
 expect(insert).toHaveBeenCalledWith(expect.objectContaining({workspace_id:ws,tender_id:'case-id',kind:'required_fact_source_checked',detail:expect.objectContaining({source_sha256:'b'.repeat(64),original_plan_reference:plan,notice_title:fixture.original.title})}));
 const partial=await POST(request({selection,action:'admit',digest,confirmed:true}));expect(partial.status).toBe(201);expect(await partial.json()).toMatchObject({ok:true,id:'case-id',factEvidenceStatus:'partial'});
});
