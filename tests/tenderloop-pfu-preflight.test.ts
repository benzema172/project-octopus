import {expect,test} from "vitest";
import {parsePfuPages,decodePfuWorker,indexPfuPreview,indexSavedPfu,pfuEvidenceDocument} from "../lib/tenders/pfu-preflight";
const h="a".repeat(64),text="Wykonanie instalacji kanalizacji sanitarnej i wodociągowej.\nNie obejmuje wykonania instalacji elektrycznych.\nDostawa urządzeń wentylacji bez montażu.\nOpracowanie projektu instalacji elektrycznych.\nWzmianka o światłowodach.\nWykonanie fundamentów.";
const preview={name:"PFU.pdf",sha256:h,pageCount:30,pages:[{page:24,text,truncated:false},{page:26,text:"",truncated:false}]};
test("explicit page budget, validated worker reply and no duplicate/out-of-range pages",()=>{
 expect(parsePfuPages("1, 24; 200")).toEqual([1,24,200]);for(const x of ["","1,1","0","201","1,2,3,4,5,6","1-5","1e2","1.5"])expect(parsePfuPages(x)).toBeNull();
 expect(decodePfuWorker({pageCount:30,pages:preview.pages},[24,26])).toEqual({pageCount:30,pages:preview.pages});expect(decodePfuWorker({pageCount:30,pages:preview.pages},[26,24])).toBeNull();expect(decodePfuWorker({pageCount:23,pages:preview.pages},[24,26])).toBeNull();expect(decodePfuWorker({pageCount:30,pages:[{page:24,text:"a".repeat(4001),truncated:false}]},[24])).toBeNull();
});
test("scope evidence is exact, distinguishes works, design-only, mentions, and restrictions",()=>{
 const r=indexPfuPreview(preview,"https://example.test/pfu.pdf");expect(r.rows).toHaveLength(6);for(const q of r.rows){expect(q.page).toBe(24);expect(text.slice(q.offset,q.offset+q.quote.length)).toBe(q.quote);expect(q.sha256).toBe(h);expect(q.sourceUrl).toBe("https://example.test/pfu.pdf");}
 expect(r.rows.find(x=>x.quote.startsWith("Wykonanie instalacji"))).toMatchObject({kind:"works",industries:expect.arrayContaining(["sanitary"])});expect(r.rows.find(x=>x.quote.startsWith("Nie obejmuje"))).toMatchObject({kind:"restriction"});expect(r.rows.find(x=>x.quote.startsWith("Dostawa"))).toMatchObject({kind:"restriction"});expect(r.rows.find(x=>x.quote.startsWith("Opracowanie"))).toMatchObject({kind:"design_or_supply"});expect(r.rows.find(x=>x.quote.startsWith("Wzmianka"))).toMatchObject({kind:"mention"});
});
test("only selected exact source quotes persisted and roundtrip retain PDF page and offset; no protected URI",()=>{
 const r=indexPfuPreview(preview,null).rows;const selected=[r[0],r[2]];const doc=pfuEvidenceDocument(preview,selected,"https://official.test/pfu.pdf")!;expect(doc.content_excerpt).toContain(h);expect(doc.content_excerpt).not.toContain(r[1].quote);expect(pfuEvidenceDocument(preview,[{...r[0],quote:"Zmyślony zakres robót"}],null)).toBeNull();expect(pfuEvidenceDocument(preview,[r[0],r[0]],null)).toBeNull();expect(pfuEvidenceDocument(preview,[],null)).toBeNull();expect(pfuEvidenceDocument(preview,selected,"javascript:alert(1)")!.source_url).toBeNull();
 const stored=indexSavedPfu([{...doc,id:"1",version:1}]);expect(stored.rows).toHaveLength(2);for(const v of stored.rows){expect(v.page).toBe(24);expect(v.sha256).toBe(h);expect(v.documentId).toBe("1");expect(text.slice(v.offset,v.offset+v.quote.length)).toBe(v.quote);}
});
test("latest saved PFU only, ties and unknown version ambiguous; no source page guessed",()=>{
 const b={title:"PFU",id:"a",version:1,content_excerpt:"Wykonanie instalacji wodociągowej."};const r=indexSavedPfu([b,{...b,id:"b",version:2,content_excerpt:"Wykonanie instalacji elektrycznej."},{...b,title:"Referencje"}]);expect(r.documents).toBe(1);expect(r.rows.every(x=>x.documentId==="b"&&x.page===null)).toBe(true);expect(r.rows.length).toBeGreaterThan(0);expect(indexSavedPfu([b,{...b,id:"c"}]).ambiguous).toBe(1);expect(indexSavedPfu([b,{...b,id:"c",version:null}]).rows).toHaveLength(0);
});
test("no positive work claim from list under exclusion header",()=>{
 const p={...preview,pages:[{page:24,truncated:false,text:"Zakres nie obejmuje:\n- wykonania instalacji wodociągowej.\n- wykonania fundamentów.\nZakres robót:\nWykonanie instalacji elektrycznych."}]};const r=indexPfuPreview(p,null);expect(r.rows.filter(x=>x.kind==="works").map(x=>x.quote)).toEqual(["Wykonanie instalacji elektrycznych."]);
});
