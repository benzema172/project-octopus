import {beforeEach,afterEach,expect,it,vi} from "vitest";
import {searchDocumentExcerpts} from "../lib/tenders/document-chat";
const mock=vi.hoisted(()=>({user:vi.fn(),member:vi.fn(),access:vi.fn(),from:vi.fn(),env:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/auth",()=>({getRequestUser:mock.user}));
vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mock.member}));
vi.mock("@/lib/authorization",()=>({hasDomainAccess:mock.access}));
vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:mock.from})}));
vi.mock("../lib/env",()=>({getOptionalEnv:mock.env}));
vi.mock("@/lib/tenders/document-chat",()=>import("../lib/tenders/document-chat"));
vi.mock("@/lib/tenders/document-chat-provider",()=>import("../lib/tenders/document-chat-provider"));
vi.mock("@/lib/tenders/policy",()=>import("../lib/tenders/policy"));
import {POST} from "../app/api/company/tenders/document-chat/route";
const workspaceId="00000000-0000-4000-8000-000000000001",tenderId="00000000-0000-4000-8000-000000000002";
const docs=[{id:"old",title:"SWZ",version:1,content_excerpt:"Gwarancja: 24 miesiące."},{id:"current",title:"SWZ",version:2,source_url:"https://example.test/swz",content_excerpt:"Warunki umowy.\n  Gwarancja: 60 miesięcy.\nInne postanowienia."},{id:"other",title:"Projekt",version:1,source_url:"javascript:alert(1)",content_excerpt:"Wymagany okres gwarancji 48 miesięcy."}];
const req=(payload:Record<string,unknown>={})=>new Request("https://test.local/api/company/tenders/document-chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,tenderId,question:"Jaki okres gwarancji?",...payload})});
function builder(data:unknown){const b={select:vi.fn(),eq:vi.fn(),order:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data,error:null}),limit:vi.fn().mockResolvedValue({data,error:null})};for(const f of [b.select,b.eq,b.order])f.mockReturnValue(b);return b;}
beforeEach(()=>{vi.resetAllMocks();mock.user.mockResolvedValue({id:"actor"});mock.member.mockResolvedValue("member");mock.access.mockResolvedValue(true);mock.env.mockImplementation((key:string)=>({"TENDER_DOCUMENT_CHAT_GEMINI_ENABLED":"true","GEMINI_API_KEY":"test","AI_PROVIDER":"gemini"} as Record<string,string>)[key]);});
afterEach(()=>vi.unstubAllGlobals());
it("returns exact original quotes and offsets, newest exact-title version, not inferred pages or unsafe source",()=>{
 const r=searchDocumentExcerpts("Jaki okres gwarancji?",docs);
 expect(r.citations.map(x=>x.documentId)).not.toContain("old");expect(r.citations.length).toBe(2);
 for(const c of r.citations){const s=docs.find(d=>d.id===c.documentId)!.content_excerpt;expect(s.slice(c.offset,c.offset+c.quote.length)).toBe(c.quote);expect(c).not.toHaveProperty("page");}
 expect(r.citations.find(c=>c.documentId==="other")!.sourceUrl).toBeNull();expect(r.coverage.readable).toBe(2);
});
it("doesn't invent a match and reports capped coverage",()=>{expect(searchDocumentExcerpts("pompy",docs).citations).toEqual([]);expect(searchDocumentExcerpts("gwarancja",Array(76).fill(docs[0])).coverage.limitReached).toBe(true);});
it("rejects unauthenticated and cross-tenant access before service reads",async()=>{mock.user.mockResolvedValueOnce(null);expect((await POST(req())).status).toBe(401);mock.access.mockResolvedValueOnce(false);expect((await POST(req())).status).toBe(403);expect(mock.from).not.toHaveBeenCalled();});
it("scopes every doc query to authenticated workspace and actual tender; no AI request unless chosen",async()=>{
 const caseQ=builder({id:tenderId,status:"detailed"}),docQ=builder(docs);mock.from.mockReturnValueOnce(caseQ).mockReturnValueOnce(docQ);const f=vi.fn();vi.stubGlobal("fetch",f);
 const response=await POST(req());expect(response.status).toBe(200);const body=await response.json();expect(body.mode).toBe("search");expect(docQ.eq).toHaveBeenCalledWith("workspace_id",workspaceId);expect(docQ.eq).toHaveBeenCalledWith("tender_id",tenderId);expect(docQ.limit).toHaveBeenCalledWith(76);expect(f).not.toHaveBeenCalled();
});
it("does not cross into another tender or send when readonly",async()=>{
 mock.from.mockReturnValueOnce(builder(null));expect((await POST(req({useAi:true}))).status).toBe(404);expect(mock.from).toHaveBeenCalledTimes(1);
 mock.from.mockReturnValueOnce(builder({id:tenderId,status:"detailed"})).mockReturnValueOnce(builder(docs));mock.access.mockResolvedValueOnce(true).mockResolvedValueOnce(false);const f=vi.fn();vi.stubGlobal("fetch",f);
 const body=await (await POST(req({useAi:true}))).json();expect(body.mode).toBe("search");expect(body.aiUnavailable).toBe(true);expect(f).not.toHaveBeenCalled();
});
it("configured Gemini chooses exact source indices only; tampering falls back and no metadata is sent",async()=>{
 const f=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:'{"ids":[1]}' }]}}]}))).mockResolvedValueOnce(new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:'{"ids":[999]}' }]}}]})));vi.stubGlobal("fetch",f);
 for(let i=0;i<2;i++){mock.from.mockReturnValueOnce(builder({id:tenderId,status:"detailed"})).mockReturnValueOnce(builder(docs));const body=await (await POST(req({useAi:true}))).json();expect(body.mode).toBe(i===0?"ai-evidence":"search");expect(body.citations.every((c:{quote:string})=>docs.some(d=>d.content_excerpt.includes(c.quote)))).toBe(true);}
 const sent=JSON.parse(f.mock.calls[0][1].body);expect(sent.contents[0].parts[0].text).not.toContain("https://example.test/swz");expect(sent.contents[0].parts[0].text).not.toContain(workspaceId);
});
it("AI unavailable unless explicitly enabled and detail accepted",async()=>{
 mock.env.mockReturnValue(undefined);mock.from.mockReturnValueOnce(builder({id:tenderId,status:"detailed"})).mockReturnValueOnce(builder(docs));const f=vi.fn();vi.stubGlobal("fetch",f);
 expect((await (await POST(req({useAi:true}))).json()).mode).toBe("search");expect(f).not.toHaveBeenCalled();
});

it("rejects cross-origin and non-JSON requests without service reads",async()=>{for(const headers of [new Headers({"Content-Type":"application/json","Origin":"https://evil.test"}),new Headers({"Content-Type":"text/plain"})]){const r=await POST(new Request("https://test.local/api/company/tenders/document-chat",{method:"POST",headers,body:"{}"}));expect([403,415]).toContain(r.status);}expect(mock.from).not.toHaveBeenCalled();});

it("preserves explicit page markers only from recorded PDF/OCR extraction",()=>{const sha="a".repeat(64);const docs=[{id:"native",title:"SWZ.pdf",version:1,content_excerpt:`[Wyciąg z lokalnego pliku; SHA-256: ${sha}; odczyt natywny]\n[Strona 3]\nGwarancja: 36 miesięcy.\n[Strona 5]\nGwarancja: 60 miesięcy.`},{id:"ocr",title:"Skan — OCR strona 2",version:1,content_excerpt:`[Wyciąg OCR strony 2/6; SHA-256 oryginału: ${sha}; Gemini]\nGwarancja: 48 miesięcy.`},{id:"manual",title:"Ręczny",version:1,content_excerpt:"[Strona 12]\nGwarancja: 24 miesiące."}];const r=searchDocumentExcerpts("Gwarancja",docs);expect(r.citations.find(c=>c.quote.includes("36"))?.pageLabel).toBe(3);expect(r.citations.find(c=>c.quote.includes("60"))?.pageLabel).toBe(5);expect(r.citations.find(c=>c.documentId==="ocr")?.pageLabel).toBe(2);expect(r.citations.find(c=>c.documentId==="manual")).not.toHaveProperty("pageLabel");});

it("uses actual local PDF raster page marker, never manual image page",()=>{const sha="b".repeat(64);const files=[{id:"pdf",title:"Skan PDF",content_excerpt:`[Wyciąg OCR: strona 42/100 (z PDF); SHA-256 PDF: ${sha}; PDFium i Tesseract lokalnie (pol+eng); pewność nieustalona; wymaga weryfikacji]\nWadium 10000 zł.`},{id:"image",title:"Obraz",content_excerpt:`[Wyciąg OCR: strona 42/100 (numer podany ręcznie); SHA-256 obrazu: ${sha}; Tesseract lokalnie (pol+eng); pewność nieustalona]\nWadium 20000 zł.`}];const r=searchDocumentExcerpts("Wadium",files);expect(r.citations.find(c=>c.documentId==="pdf")?.pageLabel).toBe(42);expect(r.citations.find(c=>c.documentId==="image")).not.toHaveProperty("pageLabel");});

it("partial provider selection keeps the original deterministic citations, no second call",async()=>{
 const f=vi.fn().mockResolvedValue(Response.json({candidates:[{finishReason:"MAX_TOKENS",content:{parts:[{text:'{"ids":[1]}'}]}}]}));vi.stubGlobal("fetch",f);
 mock.from.mockReturnValueOnce(builder({id:tenderId,status:"detailed"})).mockReturnValueOnce(builder(docs));
 const result=await (await POST(req({useAi:true}))).json();
 expect(result).toMatchObject({mode:"search",aiUnavailable:true,receipt:{status:"partial",calls:1}});
 expect(result.citations).toHaveLength(2);expect(f).toHaveBeenCalledOnce();
});

it("retains selected native page numbers, exact headings and offsets, and rejects non-increasing markers",()=>{
 const sha="a".repeat(64),header=`[Wyciąg z lokalnego pliku; SHA-256: ${sha}; test]`;
 const d={id:"selected",title:"SWZ.pdf",version:1,content_excerpt:`${header}\nPDF strona 24 – Gwarancja: 36 miesięcy.\nPDF strona 30 – Wadium 1000 zł.\nWadium wpłacane przelewem.`};
 const c=searchDocumentExcerpts("Gwarancja wadium",[d]).citations;
 expect(c.map(x=>x.pageLabel).sort()).toEqual([24,30,30]);
 expect(c.every(x=>d.content_excerpt.slice(x.offset,x.offset+x.quote.length)===x.quote&&!x.quote.startsWith("PDF strona"))).toBe(true);
 const invalid={...d,content_excerpt:d.content_excerpt.replace("strona 30","strona 23")};expect(searchDocumentExcerpts("Gwarancja wadium",[invalid]).citations.every(x=>x.pageLabel===undefined)).toBe(true);
});
