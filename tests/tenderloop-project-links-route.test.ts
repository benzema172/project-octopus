import {beforeEach,expect,test,vi} from "vitest";
import {createHash} from "node:crypto";
const m=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),insert:vi.fn(),eq:vi.fn()}));
vi.mock("@/lib/auth",()=>({getRequestUser:m.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:m.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:m.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:m.from})}));
vi.mock("@/lib/tenders/drawing-estimate-links",()=>import("../lib/tenders/drawing-estimate-links"));
vi.mock("@/lib/tenders/local-document-semantic",()=>import("../lib/tenders/local-document-semantic"));
vi.mock("@/lib/tenders/reviewed-project-links",()=>import("../lib/tenders/reviewed-project-links"));
vi.mock("@/lib/tenders/market-observation",()=>import("../lib/tenders/market-observation"));
import {GET,POST} from "../app/api/company/tenders/project-links/route";
import {drawingEstimateIndex} from "../lib/tenders/drawing-estimate-links";
import {drawingLinkSource,excerptLinkSource,linkRow,projectDocumentKey,PROJECT_LINK_KIND,PROJECT_UNLINK_KIND} from "../lib/tenders/reviewed-project-links";
import {collectLocalDocumentPassages} from "../lib/tenders/local-document-semantic";
import type {EstimateInput} from "../lib/tenders/estimates";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const ws=id(1),actor=id(2),tenderId=id(3),url="https://test.local/api/company/tenders/project-links";
const now="2026-12-25T20:20:00.000Z";
const row={id:"r1",label:"Płytki podłogowe",reference:"KNR 1",unit:"m2",quantity:23,source:"boq",applies_to:["boq","full"],material:60,labor_hours:1,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed"} as EstimateInput["rows"][number];
const snapshot:EstimateInput={revision:1,labor_rate:30,overhead:0,profit:0,rows:[row]};
const d={id:id(4),title:"Projekt.pdf",version:1,created_at:now,source_url:null,content_excerpt:"Posadzka z płytek gresowych w korytarzu."};
const source=drawingLinkSource({name:"Rzut.pdf",sha256:"a".repeat(64),page:1,total:3,geometry:{originalWidth:500,originalHeight:250,width:1000,height:500}},{text:"Płytki podłogowe",start:2,end:18,x:10,y:15,w:100,h:20});
const proposal={revision:1,documentKey:projectDocumentKey([d]),row:linkRow(drawingEstimateIndex(snapshot).rows[0]),source,confirmed:true};
let c:{id:string;status:string}|null,rev:{revision:number;snapshot:EstimateInput}|null,docs:typeof d[],events:Record<string,unknown>[],documentCount:number|null,eventCount:number|null;
beforeEach(()=>{
 vi.clearAllMocks();c={id:tenderId,status:"detailed"};rev={revision:1,snapshot};docs=[d];events=[];documentCount=null;eventCount=null;
 m.user.mockResolvedValue({id:actor});m.member.mockResolvedValue("member");m.access.mockResolvedValue(true);
 m.insert.mockImplementation(async e=>{if(events.some(old=>old.id===e.id))return {error:{code:"23505"}};events.push({...e,created_at:now});return {error:null};});
 m.from.mockImplementation((table:string)=>{
  const filters=new Map();const q={select:()=>q,eq:(k:string,v:unknown)=>{m.eq(table,k,v);filters.set(k,v);return q;},order:()=>q,in:()=>q,
   limit:()=>table==="tender_documents"?Promise.resolve({data:docs,error:null,count:documentCount??docs.length}):table==="tender_events"?Promise.resolve({data:events,error:null,count:eventCount??events.length}):q,
   maybeSingle:()=>Promise.resolve({data:table==="tender_cases"?c:table==="tender_estimate_revisions"?rev:events.find(e=>e.id===filters.get("id"))??null,error:null}),insert:m.insert};return q;
 });
});
const get=()=>new Request(url+"?workspaceId="+ws+"&tenderId="+tenderId);
const post=(b:unknown,origin="https://test.local")=>new Request(url,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(b)});
const body={workspaceId:ws,tenderId,action:"review",proposal};
test("read and write authorization, scope, same-origin and no arbitrary data",async()=>{
 m.user.mockResolvedValueOnce(null);expect((await GET(get())).status).toBe(401);
 m.access.mockResolvedValueOnce(false);expect((await GET(get())).status).toBe(403);
 expect(m.from).not.toHaveBeenCalled();
 expect((await POST(post(body,"https://other.invalid"))).status).toBe(403);
 m.access.mockResolvedValueOnce(false);expect((await POST(post(body))).status).toBe(403);
 expect((await POST(post({...body,extra:"x".repeat(22000)}))).status).toBe(413);
 expect((await POST(post({...body,proposal:{...proposal,source:{...source,blob:"private"}}}))).status).toBe(409);
 expect(m.insert).not.toHaveBeenCalled();
});
test("durable save and reread same link with provenance, idempotency, exact revocation and reapproval",async()=>{
 const saved=await (await POST(post(body))).json();expect(saved.saved).toBe(true);
 expect(events).toHaveLength(1);expect(events[0]).toMatchObject({kind:PROJECT_LINK_KIND,workspace_id:ws,tender_id:tenderId,actor_id:actor});
 expect(JSON.stringify(events[0])).not.toContain("unitCost");
 expect((await (await GET(get())).json()).links[0]).toMatchObject({id:saved.id,status:"current",link:{row:{id:"r1"},source,documentDigest:createHash("sha256").update(proposal.documentKey!).digest("hex")}});
 expect((await (await POST(post(body))).json()).duplicate).toBe(true);expect(events).toHaveLength(1);
 expect((await POST(post({...body,proposal:{...proposal,source:{...source,label:{...source.label,x:11}}}}))).status).toBe(409);
 expect((await POST(post({workspaceId:ws,tenderId,action:"revoke",targetId:saved.id,confirmed:false}))).status).toBe(400);
 expect((await POST(post({workspaceId:ws,tenderId,action:"revoke",targetId:saved.id,confirmed:true}))).status).toBe(200);
 expect(events[1].kind).toBe(PROJECT_UNLINK_KIND);
 expect((await (await GET(get())).json()).links).toEqual([]);
 const next=await (await POST(post(body))).json();expect(next.saved).toBe(true);expect(next.id).not.toBe(saved.id);
 expect((await (await GET(get())).json()).links[0]).toMatchObject({id:next.id,generation:2,status:"current"});
 expect(m.eq).toHaveBeenCalledWith("tender_events","workspace_id",ws);expect(m.eq).toHaveBeenCalledWith("tender_events","tender_id",tenderId);
 expect(m.access).toHaveBeenCalledWith(expect.objectContaining({level:"write"}));
});
test("stale versions, wrong row, no detailed analysis and absent case cannot be saved",async()=>{
 expect((await POST(post({...body,proposal:{...proposal,confirmed:false}}))).status).toBe(409);
 expect((await POST(post({...body,proposal:{...proposal,row:{...proposal.row,quantity:24}}}))).status).toBe(409);
 c={id:tenderId,status:"formal"};expect((await POST(post(body))).status).toBe(409);
 c=null;expect((await GET(get())).status).toBe(404);expect((await POST(post(body))).status).toBe(404);
 c={id:tenderId,status:"priced"};rev=null;expect((await POST(post(body))).status).toBe(409);
 rev={revision:1,snapshot};await POST(post(body));
 docs=[{...d,version:2}];expect((await (await GET(get())).json()).links[0].status).toBe("stale");expect((await POST(post(body))).status).toBe(409);
 docs=[d];rev={revision:2,snapshot};expect((await (await GET(get())).json()).links[0].status).toBe("stale");
});
test("source excerpt is exact, page not invented, both links stored as same relation type",async()=>{
 const p=collectLocalDocumentPassages(docs).passages[0];
 const excerpt=excerptLinkSource(p);
 expect((await POST(post({...body,proposal:{...proposal,source:{...excerpt,quote:"Wymyślony cytat"}}}))).status).toBe(409);
 expect((await POST(post({...body,proposal:{...proposal,source:{...excerpt,pageLabel:1}}}))).status).toBe(409);
 expect((await POST(post({...body,proposal:{...proposal,source:excerpt}}))).status).toBe(200);
 expect((await (await GET(get())).json()).links[0].link.source).toEqual(excerpt);
 docs=[{...d,content_excerpt:"Zmieniony tekst."}];expect((await (await GET(get())).json()).links[0].status).toBe("stale");
});

test("a provider row cap lower than requested cannot disguise an incomplete history or document set",async()=>{
 await POST(post(body));eventCount=2;const list=await (await GET(get())).json();expect(list.partial).toBe(true);expect(list.writable).toBe(false);expect((await POST(post(body))).status).toBe(409);
 eventCount=null;documentCount=2;const missing=await (await GET(get())).json();expect(missing.documentKey).toBeNull();expect(missing.links[0].status).toBe("stale");expect((await POST(post(body))).status).toBe(409);
});
test("OCR relation keeps provenance, cannot duplicate a reviewed native area or approve weak OCR",async()=>{
 const native=await (await POST(post(body))).json();
 const ocrSource={...source,kind:"pdf_ocr",label:{...source.label,start:0,end:source.label.text.length,ocr:{engine:"tesseract.js-7.0.0",line:1,confidence:94,rotation:0}}};
 const ocrBody={...body,proposal:{...proposal,source:ocrSource}};
 expect((await POST(post(ocrBody))).status).toBe(409);
 expect((await POST(post({workspaceId:ws,tenderId,action:"revoke",targetId:native.id,confirmed:true}))).status).toBe(200);
 expect((await POST(post({...ocrBody,proposal:{...ocrBody.proposal,source:{...ocrSource,label:{...ocrSource.label,ocr:{...ocrSource.label.ocr,confidence:40}}}}}))).status).toBe(409);
 const saved=await (await POST(post(ocrBody))).json();expect(saved.saved).toBe(true);
 expect((await (await GET(get())).json()).links[0]).toMatchObject({status:"current",link:{source:ocrSource}});
});
