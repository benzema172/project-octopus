import {describe,it,expect} from "vitest";
import {PDFDocument} from "pdf-lib";
import * as X from "xlsx";
import {auditOfferPackage,checkOfferFileLimits,emptyTaskReview,identifyOfferFormat,inspectOfferFiles,officeContainer,type FileReview,type TaskReview} from "../lib/tenders/offer-package-audit";
import {buildSwzTaskBook,generateSwzCandidates,selectionFor,type SwzDoc} from "../lib/tenders/swz-document-tasks";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const ts="2026-12-26T01:00:00Z",deadline="2027-01-04T23:30:00Z";
const docs:SwzDoc[]=[{id:id(1),title:"SWZ.pdf",version:2,created_at:ts,content_excerpt:"[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; test]\n[Strona 1]\nDo oferty należy dołączyć formularz ofertowy.\n[Strona 2]\nDo oferty należy dołączyć polisę OC.\n[Strona 3]\nNa wezwanie wykonawca składa wykaz robót.\n[Strona 4]\nJeżeli dotyczy, do oferty należy dołączyć pełnomocnictwo.",source_url:"https://example.test"}];
function book(includeUnknown=false){const g=generateSwzCandidates(docs);return buildSwzTaskBook({documentKey:g.documentKey,offerAnchor:"2027-01-04T23:30:00.000Z",confirmed:true,tasks:g.candidates.filter(c=>includeUnknown||c.stage!=="review").map(c=>selectionFor(c,null,false))},docs,deadline,id(99),ts)!;}
async function pdf(){const d=await PDFDocument.create();d.addPage();return new Uint8Array(await d.save());}
const make=(name:string,bytes:Uint8Array)=>new File([new Uint8Array(bytes)],name);
describe("local final tender file review",()=>{
 it("inspects actual bytes and hashes, rejects mismatches, truncated PDF, and unsupported archive",async()=>{
  const b=await pdf(),files=await inspectOfferFiles([make("oferta.pdf",b),make("oferta.xlsx",b),make("bad.pdf",b.slice(0,40)),make("archive.zip",new Uint8Array([80,75,3,4,0]))]);
  expect(files[0]).toMatchObject({format:"pdf",problem:null});expect(files[1].problem).toContain("rozszerzeniu");expect(files[2].format).toBeNull();expect(files[3].format).toBeNull();expect(files[0].sha256).toMatch(/^[a-f0-9]{64}$/);expect(files[1].sha256).toBe(files[0].sha256);
  expect(checkOfferFileLimits([{name:"a",size:21*1024*1024}])).not.toBeNull();expect(checkOfferFileLimits([])).not.toBeNull();
  expect(identifyOfferFormat("../file.pdf",b).format).toBeNull();
 });
 it("distinguishes actual generated OOXML workbook from arbitrary ZIP, and rejects broken directory",()=>{
  const w=X.utils.book_new();X.utils.book_append_sheet(w,X.utils.aoa_to_sheet([["a",1]]),"Test");
  const b=new Uint8Array(X.write(w,{bookType:"xlsx",type:"array",compression:true}));
  expect(officeContainer(b)).toBe("xlsx");expect(identifyOfferFormat("test.xlsx",b)).toEqual({format:"xlsx",problem:null});
  expect(identifyOfferFormat("test.docx",b).problem).not.toBeNull();expect(officeContainer(b.slice(0,-5))).toBeNull();
  const c=b.slice();const view=new DataView(c.buffer);view.setUint16(6,view.getUint16(6,true)|1,true);expect(officeContainer(c)).toBeNull();
 });
 it("blocks missing, wrong format, unknown validity, expiry, unassigned duplicate, stale and unknown stage; uses Warsaw date",async()=>{
  const b=book(),fs=await inspectOfferFiles([make("formularz.pdf",await pdf()),make("oc.txt",new TextEncoder().encode("Polisa OC"))]);
  const ids=b.tasks.filter(t=>t.stage==="offer").map(t=>t.id);expect(ids).toHaveLength(2);
  const t:Record<string,TaskReview>=Object.fromEntries(ids.map((id,i)=>[id,{files:[fs[i].id],formats:[i?"txt":"pdf"],formatBasis:"SWZ rozdział 5",contentConfirmed:true}]));
  const valid:Record<string,FileReview>={[fs[0].id]:{validity:"not_required",validUntil:"",validityBasis:"Formularz aktualny"},[fs[1].id]:{validity:"dated",validUntil:"2027-01-05",validityBasis:"Polisa str. 1"}};
  const run=(tasks=t,review=valid,files=fs,current=true,confirmed=true)=>auditOfferPackage(b,files,tasks,review,current,confirmed);
  expect(run()).toMatchObject({ready:true,date:"2027-01-05",required:2,unknown:0,later:1});
  expect(run({...t,[ids[0]]:emptyTaskReview()}).ready).toBe(false);
  expect(run({...t,[ids[0]]:{...t[ids[0]],formats:["xlsx"]}}).results[0].issues.join()).toContain("poza");
  expect(run(t,{...valid,[fs[1].id]:{...valid[fs[1].id],validUntil:"2027-01-04"}}).results[1].issues.join()).toContain("wygasa");
  expect(run(t,{}).ready).toBe(false);expect(run(t,valid,fs,false).ready).toBe(false);expect(run(t,valid,fs,true,false).ready).toBe(false);
  expect(run(t,valid,[...fs,{...fs[0],id:"duplicate"}]).ready).toBe(false);
  expect(auditOfferPackage(book(true),fs,t,valid,true,true).unknown).toBe(1);
  expect(auditOfferPackage(book(true),fs,t,valid,true,true).ready).toBe(false);
 });
});
