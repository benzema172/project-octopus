import {expect,test,vi} from "vitest";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {previewOfficialPlan} from "../lib/tenders/official-plan";
import {importPlanRadar} from "../lib/tenders/plan-radar";
const ref="2026/BZP 00025184/11/P";
const body=gunzipSync(Buffer.from(readFileSync(new URL("./fixtures/official-plan-lekno.pdf.gz.b64",import.meta.url),"utf8"),"base64"));
const history=importPlanRadar({ref:"2026/BZP 00025184/10/P",publicationDate:"2026-11-24",planYear:2026,verified:true,rows:"1.1.1\tPróba\t1000,00\t\t\t2"}).records;
const pdf=()=>new Response(new Uint8Array(body),{headers:{"Content-Type":"application/pdf"}});
test("manual known official reference verifies original public PDF, only one canonical fetch and no mutation",async()=>{
 const fetcher=vi.fn().mockImplementation(pdf);
 const before=JSON.stringify(history);
 const result=await previewOfficialPlan(history,ref,fetcher);
 expect(result).toMatchObject({ref,planYear:2026,previousVersion:10,publicationDate:"2026-12-07"});
 expect(result.rows).toContain("1.1.18");
 expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
 expect(fetcher).toHaveBeenCalledTimes(1);
 expect(fetcher).toHaveBeenCalledWith("https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00025184%2F11%2FP",expect.objectContaining({method:"GET",redirect:"error",credentials:"omit",cache:"no-store"}));
 expect(JSON.stringify(history)).toBe(before);
});
test("reject arbitrary URL, unknown family, stale ref and conflicting years without fetching",async()=>{
 const fetcher=vi.fn();
 for(const bad of ["https://attacker.example/file", "2026/BZP 11111111/11/P","2026/BZP 00025184/09/P","2026/BZP 00025184/10/P"])await expect(previewOfficialPlan(history,bad,fetcher)).rejects.toThrow();
 await expect(previewOfficialPlan([...history,{...history[0],planYear:2027}],ref,fetcher)).rejects.toThrow();
 expect(fetcher).not.toHaveBeenCalled();
});
test("reject mismatch of actual PDF reference, plan year or publication date",async()=>{
 await expect(previewOfficialPlan(history,"2026/BZP 00025184/12/P",vi.fn().mockImplementation(pdf))).rejects.toMatchObject({status:409});
 await expect(previewOfficialPlan(history.map(x=>({...x,planYear:2027})),ref,vi.fn().mockImplementation(pdf))).rejects.toMatchObject({status:409});
 await expect(previewOfficialPlan(history.map(x=>({...x,publicationDate:"2026-12-08"})),ref,vi.fn().mockImplementation(pdf))).rejects.toMatchObject({status:409});
});
test("404 is unknown, reject MIME, redirects and oversize",async()=>{
 await expect(previewOfficialPlan(history,ref,vi.fn().mockResolvedValue(new Response(null,{status:404})))).rejects.toThrow(/nie potwierdza braku nowszych wersji/);
 const redirected=pdf();Object.defineProperty(redirected,"redirected",{value:true});
 for(const r of [redirected,new Response("not a PDF"),new Response(new Uint8Array(2*1024*1024+1),{headers:{"Content-Type":"application/pdf"}}),new Response("pdf",{headers:{"Content-Type":"application/pdf","Content-Length":"3000000"}})])await expect(previewOfficialPlan(history,ref,vi.fn().mockResolvedValue(r))).rejects.toThrow();
});
