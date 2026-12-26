import {describe,it,expect} from "vitest";
import {annotationKey,appendAnnotation,pdfRegionSource,readAnnotationBook,readAnnotationSource,regionFromPoints,samePdfRegionPage,sealAnnotationBook,sourceCurrent,targetCurrent,unsealAnnotationBook,type AnnotationBook,type AnnotationTarget,type QuestionSnapshot} from "../lib/tenders/page-annotations";
import {linkRow,excerptLinkSource} from "../lib/tenders/reviewed-project-links";
import type {LocalPdfPage} from "../lib/tenders/local-pdf-preview";
import type {DrawingCostRow} from "../lib/tenders/drawing-estimate-links";
const id="00000000-0000-4000-8000-000000000001",id2="00000000-0000-4000-8000-000000000002",id3="00000000-0000-4000-8000-000000000003",scope=[id,id2,id3].join("/");
const g={width:1000,height:500,originalWidth:600,originalHeight:300};
const pdf:LocalPdfPage={name:"rys.pdf",sha256:"a".repeat(64),page:1,total:2,geometry:g,blob:new Blob()};
const p={id:"p",documentId:id,title:"Projekt",version:2,quote:"Przejścia z uszczelnieniem.",offset:20,sourceUrl:null,pageLabel:3};
const source=pdfRegionSource(pdf,{x:10,y:15,w:100,h:50})!;
const empty:AnnotationBook={schema:1,annotations:[]};
const row:DrawingCostRow={id:"a",label:"Przejście",reference:"P1",documentRevision:null,unit:"szt",quantity:2,origin:"boq",variants:["full"],unitCost:10,lineCost:20};
const q:QuestionSnapshot={id:id2,version:1,title:"Przejścia",body:"Kto odpowiada za przejścia?"};
describe("local page annotations",()=>{
 it("binds two corners to exact PDF, geometry and document version",()=>{
  expect(regionFromPoints({x:110,y:65},{x:10,y:15},g)).toEqual(source.region);
  expect(regionFromPoints({x:1,y:1},{x:2,y:2},g)).toBeNull();
  expect(regionFromPoints({x:-1,y:1},{x:50,y:50},g)).toBeNull();
  expect(readAnnotationSource({...source,region:{x:999,y:2,w:20,h:10}})).toBeNull();
  expect(samePdfRegionPage(source,{...pdf,sha256:"b".repeat(64)})).toBe(false);
  expect(samePdfRegionPage(source,{...pdf,page:2})).toBe(false);
  expect(sourceCurrent({source,documentKey:"[]"},"[]",[],pdf)).toBe("current");
  expect(sourceCurrent({source,documentKey:"[]"},"[]",[],null)).toBe("unopened");
  expect(sourceCurrent({source,documentKey:"[]"},"[1]",[],pdf)).toBe("stale");
 });
 it("keeps all comment versions and exact source; never overwrites or reanchors",()=>{
  const b=appendAnnotation(empty,source,"[]","Pierwszy komentarz",null,null,"2026-12-01T10:00:00Z",id);
  const target:AnnotationTarget={kind:"row",revision:2,row:linkRow(row)};
  const b2=appendAnnotation(b,source,"[]","Drugi komentarz",target,id,"2026-12-01T10:10:00Z",id3);
  expect(b.annotations[0].versions).toHaveLength(1);
  expect(b2.annotations[0].versions.map(v=>v.comment)).toEqual(["Pierwszy komentarz","Drugi komentarz"]);
  expect(b2.annotations[0].versions[1].target).toEqual(target);
  expect(()=>appendAnnotation(b2,{...source,page:2},"[]","Nie reanchoruj",null,id)).toThrow();
  expect(()=>appendAnnotation(b2,source,"unknown:foo","test",null,null)).toThrow();
 });
 it("validates exact stored excerpt and optional question/row versions",()=>{
  const e=excerptLinkSource(p);
  expect(sourceCurrent({source:e,documentKey:"[]"},"[]",[p],null)).toBe("current");
  expect(sourceCurrent({source:e,documentKey:"[]"},"[]",[{...p,offset:21}],null)).toBe("stale");
  expect(readAnnotationSource({...e,version:null})).toBeNull();
  const t:AnnotationTarget={kind:"question",question:q};
  expect(targetCurrent(t,null,0,[q])).toBe(true);
  expect(targetCurrent(t,null,0,[{...q,body:"Inna treść"}])).toBe(false);
  expect(targetCurrent(t,null,0,[{...q,version:2}])).toBe(false);
  const r:AnnotationTarget={kind:"row",revision:2,row:linkRow(row)};
  expect(targetCurrent(r,{valid:true,revision:2,rows:[row]},2,[])).toBe(true);
  expect(targetCurrent(r,{valid:true,revision:3,rows:[row]},3,[])).toBe(false);
  expect(targetCurrent(r,{valid:true,revision:2,rows:[{...row,quantity:3}]},2,[])).toBe(false);
 });
 it("encrypts exact content and rejects wrong password, changed revision or different scope",async()=>{
  const b=appendAnnotation(empty,source,"[]","Prywatny komentarz",{kind:"question",question:q},null,"2026-12-01T10:00:00Z",id);
  const salt=crypto.getRandomValues(new Uint8Array(16)).buffer,key=await annotationKey("haslo testowe 123",salt);
  const rec=await sealAnnotationBook(scope,b,1,salt,key);
  expect(new TextDecoder().decode(rec.cipher)).not.toContain("Prywatny komentarz");
  expect(await unsealAnnotationBook(rec,scope,key)).toEqual(b);
  await expect(unsealAnnotationBook({...rec,rev:2},scope,key)).rejects.toThrow();
  await expect(unsealAnnotationBook(rec,[id2,id,id3].join("/"),key)).rejects.toThrow();
  await expect(unsealAnnotationBook(rec,scope,await annotationKey("inne haslo 456",salt))).rejects.toThrow();
 });
 it("rejects malformed or oversized history and inconsistent IDs",()=>{
  const b=appendAnnotation(empty,source,"[]","Treść",null,null,"2026-12-01T10:00:00Z",id);
  expect(readAnnotationBook({...b,annotations:[b.annotations[0],b.annotations[0]]})).toBeNull();
  expect(readAnnotationBook({...b,annotations:[{...b.annotations[0],versions:[{...b.annotations[0].versions[0],version:2}]}]})).toBeNull();
  expect(()=>appendAnnotation(empty,source,"[]","x".repeat(1001),null,null)).toThrow();
 });
});
