import {afterEach,beforeEach,expect,test,vi} from "vitest";
import {organizationCandidateKey,organizationCandidates,readOrganizationBook} from "../lib/tenders/organization-register";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),eq:vi.fn(),update:vi.fn(),not:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from})}));
import {GET,POST} from "../app/api/company/tenders/organizations/route";
const ws="10000000-0000-4000-8000-000000000001",actor="10000000-0000-4000-8000-000000000002",id="10000000-0000-4000-8000-000000000003",url="https://test.local/api/company/tenders/organizations";
const version="2026-12-26T14:00:00Z",row={id,title:"Test",buyer:"Gmina Testowa",source_url:"https://platformazakupowa.pl/transakcja/123456",published_at:version,procedure_url:null,updated_at:version,formal_checklist:{fit_scope:true}};
const candidate=organizationCandidates(row,[],[]).candidates[0];
const review={candidateKey:organizationCandidateKey(candidate),confirmed:true,identity:{name:row.buyer,nip:"1234567877",regon:null,sourceUrl:row.source_url,sourceDay:"2026-12-26",quote:"Gmina Testowa; NIP: 1234567877"}};
const body={workspaceId:ws,tenderId:id,caseVersion:version,action:"bind",review};
let storedCase:unknown=row,updated:unknown={id,updated_at:"2026-12-26T15:00:00Z"},rows:unknown[]=[];
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-26T15:00:00Z"));vi.clearAllMocks();storedCase=row;updated={id,updated_at:"2026-12-26T15:00:00Z"};rows=[];
 m.user.mockResolvedValue({id:actor});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);
 m.from.mockImplementation((table:string)=>{let write=false;const q={select:()=>q,eq:(...args:unknown[])=>{m.eq(...args);return q;},not:(...args:unknown[])=>{m.not(...args);return q;},order:()=>q,limit:()=>Promise.resolve({data:table==="tender_events"?[]:rows,count:rows.length,error:null}),maybeSingle:()=>Promise.resolve({data:write?updated:storedCase,error:null}),update:(v:unknown)=>{write=true;m.update(v);return q;}};return q;});
});
afterEach(()=>vi.useRealTimers());
const post=(b:unknown,origin="https://test.local")=>new Request(url,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(b)});
const get=()=>new Request(url+"?workspaceId="+ws+"&tenderId="+id);
test("authorizes scoped exact case and registry projection with no writes, no inferred identity",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(get())).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(get())).status).toBe(403);expect(m.from).not.toHaveBeenCalled();
 const r=await GET(get()),b=await r.json();expect(b.candidates).toEqual([candidate]);expect(b.registry).toMatchObject({partial:false,groups:[],memberCount:0});expect(b.active).toEqual([]);
 expect(m.eq.mock.calls.filter(x=>x[0]==="workspace_id")).toHaveLength(4);expect(m.eq).toHaveBeenCalledWith("tender_id",id);expect(m.not).toHaveBeenCalledWith("formal_checklist->organization_book","is",null);expect(m.update).not.toHaveBeenCalled();
});
test("rejects cross-origin, stale version, invalid evidence and unavailable identity before mutation",async()=>{
 expect((await POST(post(body,"https://other.invalid"))).status).toBe(403);
 m.access.mockResolvedValueOnce(false);expect((await POST(post(body))).status).toBe(403);
 expect((await POST(post({...body,caseVersion:"stale"}))).status).toBe(409);
 expect((await POST(post({...body,review:{...review,identity:{...review.identity,nip:"123"}}}))).status).toBe(409);
 expect((await POST(post({...body,review:{...review,candidateKey:"wrong"}}))).status).toBe(409);
 expect(m.update).not.toHaveBeenCalled();
});
test("writes only reviewed book under exact case version CAS, rejects duplicate and appends revocation",async()=>{
 const r=await POST(post(body));expect(r.status).toBe(201);
 const saved=m.update.mock.calls[0][0];expect(saved.formal_checklist.fit_scope).toBe(true);
 const b=readOrganizationBook(saved.formal_checklist)!;expect(b.events).toHaveLength(1);const link=b.events[0];expect(link).toMatchObject({kind:"bind",candidate,recordedBy:actor});
 expect(m.eq).toHaveBeenCalledWith("workspace_id",ws);expect(m.eq).toHaveBeenCalledWith("id",id);expect(m.eq).toHaveBeenCalledWith("updated_at",version);
 storedCase={...row,formal_checklist:saved.formal_checklist};
 expect((await POST(post(body))).status).toBe(409);expect(m.update).toHaveBeenCalledTimes(1);
 expect((await POST(post({...body,action:"revoke",review:{id:link.id,reason:"Błędny dowód"}}))).status).toBe(201);
 expect(m.update.mock.calls[1][0].formal_checklist.organization_book.events[1]).toMatchObject({kind:"revoke",target:link.id});
 storedCase=row;updated=null;expect((await POST(post(body))).status).toBe(409);
});

test("profile never queries external sources or accepts arbitrary organization identifiers",async()=>{
 const p=(key:string)=>new Request(url+"?workspaceId="+ws+"&tenderId="+id+"&profile="+encodeURIComponent(key));
 expect((await GET(p("unknown"))).status).toBe(409);
 m.access.mockResolvedValueOnce(false);expect((await GET(p("unknown"))).status).toBe(403);
 const r=await POST(post(body));expect(r.status).toBe(201);
 const saved=m.update.mock.calls[0][0];storedCase={...row,book:saved.formal_checklist.organization_book};
 rows=[{id,title:row.title,updated_at:version,book:saved.formal_checklist.organization_book}];
 const reg=await (await GET(get())).json(),key=reg.registry.groups[0].key;
 const profile=await (await GET(p(key))).json();
 expect(profile.profile).toMatchObject({key,linkedCases:0,checked:0,wins:0,losses:0});
 expect(m.update).toHaveBeenCalledTimes(1);
 expect(m.eq).toHaveBeenCalledWith("workspace_id",ws);
});
