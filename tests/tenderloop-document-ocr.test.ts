import {expect,test,vi,afterEach} from "vitest";
import {PDFDocument,StandardFonts} from "pdf-lib";
import sharp from "sharp";
vi.mock("server-only",()=>({}));
const mock=vi.hoisted(()=>({vision:vi.fn(),user:vi.fn(),membership:vi.fn(),access:vi.fn(),from:vi.fn()}));
import {prepareTenderOcrPage,recognizeTenderOcrPage,tenderOcrAvailable} from "../lib/tenders/document-ocr";
vi.mock("@/lib/tenders/document-ocr",()=>import("../lib/tenders/document-ocr"));
vi.mock("@/lib/tenders/document-intake",()=>import("../lib/tenders/document-intake"));
vi.mock("@/lib/auth",()=>({getRequestUser:mock.user}));vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mock.membership}));vi.mock("@/lib/authorization",()=>({hasDomainAccess:mock.access}));vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:mock.from})}));
import {POST} from "../app/api/company/tenders/document-ocr/route";
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();});
const png=()=>sharp({create:{width:100,height:100,channels:3,background:"white"}}).png().toBuffer();
const vision=(r:unknown)=>new Response(JSON.stringify({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(r)}]}}]}));
const enabled=()=>{vi.stubGlobal("fetch",mock.vision);vi.stubEnv("TENDER_DOCUMENT_OCR_GEMINI_ENABLED","true");vi.stubEnv("AI_PROVIDER","gemini");vi.stubEnv("GEMINI_API_KEY","fake-test-only");};
test("isolates selected actual PDF page before model request",async()=>{
 const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);pdf.addPage().drawText("SECRET PAGE 1",{font});pdf.addPage().drawText("PAGE 2",{font});
 const p=await prepareTenderOcrPage("public.pdf",Buffer.from(await pdf.save()),2);
 expect(p).toMatchObject({page:2,pageCount:2,mimeType:"application/pdf"});expect((await PDFDocument.load(p.pageBytes)).getPageCount()).toBe(1);
 const {getDocumentProxy,extractText}=await import("unpdf");const d=await getDocumentProxy(new Uint8Array(p.pageBytes));try{const e=await extractText(d);expect(e.text.join(" ")).toContain("PAGE 2");expect(e.text.join(" ")).not.toContain("SECRET");}finally{await d.loadingTask.destroy();}
 await expect(prepareTenderOcrPage("public.pdf",Buffer.from(await pdf.save()),3)).rejects.toThrow();
});
test("image signature and page constraints, recompressed real PNG",async()=>{
 const bytes=await png();const p=await prepareTenderOcrPage("public.png",bytes,1);
 expect(p).toMatchObject({page:1,mimeType:"image/jpeg"});expect((await sharp(p.pageBytes).metadata()).format).toBe("jpeg");
 await expect(prepareTenderOcrPage("public.png",bytes,2)).rejects.toThrow();await expect(prepareTenderOcrPage("../public.png",bytes,1)).rejects.toThrow();await expect(prepareTenderOcrPage("public.png",Buffer.from("fake"),1)).rejects.toThrow();
});
test("off default, no outbound; explicit provider returns real-shaped preview with unknown confidence",async()=>{
 vi.stubEnv("TENDER_DOCUMENT_OCR_GEMINI_ENABLED","false");
 const p=await prepareTenderOcrPage("public.png",await png(),1);expect(tenderOcrAvailable()).toBe(false);await expect(recognizeTenderOcrPage(p)).rejects.toThrow();expect(mock.vision).not.toHaveBeenCalled();enabled();
 mock.vision.mockResolvedValueOnce(vision({text:"Poz. 1.2 — 3 m\n[nieczytelne]",unreadable:true}));expect(await recognizeTenderOcrPage(p)).toMatchObject({text:"[Strona 1]\nPoz. 1.2 — 3 m\n[nieczytelne]",confidence:null,unreadable:true});
 mock.vision.mockResolvedValueOnce(vision({text:"[nieczytelne]",unreadable:true}));await expect(recognizeTenderOcrPage(p)).rejects.toThrow();
});
test("authorization and explicit consent guard before outbound request",async()=>{
 const ws="00000000-0000-4000-8000-000000000001",tender="00000000-0000-4000-8000-000000000002",bytes=await png();
 const req=(consent=false)=>new Request(`https://test?workspaceId=${ws}&tenderId=${tender}&name=SWZ.png&page=1`,{method:"POST",body:new Uint8Array(bytes),headers:{"content-type":"application/octet-stream",...(consent?{"x-tender-public-ocr":"confirmed"}:{})}});
 mock.user.mockResolvedValue(null);expect((await POST(req(true))).status).toBe(401);expect(mock.from).not.toHaveBeenCalled();
 mock.user.mockResolvedValue({id:"actor"});mock.membership.mockResolvedValue("member");mock.access.mockResolvedValue(false);expect((await POST(req(true))).status).toBe(403);
 mock.access.mockResolvedValue(true);const q={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{id:tender},error:null})};q.select.mockReturnValue(q);q.eq.mockReturnValue(q);mock.from.mockReturnValue(q);
 expect((await POST(req(false))).status).toBe(400);vi.stubEnv("TENDER_DOCUMENT_OCR_GEMINI_ENABLED","false");expect((await POST(req(true))).status).toBe(503);expect(mock.vision).not.toHaveBeenCalled();enabled();mock.vision.mockResolvedValueOnce(vision({text:"Odczyt",unreadable:false}));
 expect((await POST(req(true))).status).toBe(200);expect(mock.vision).toHaveBeenCalledTimes(1);expect(q.eq.mock.calls).toContainEqual(["workspace_id",ws]);expect(q.eq.mock.calls).toContainEqual(["id",tender]);
});
