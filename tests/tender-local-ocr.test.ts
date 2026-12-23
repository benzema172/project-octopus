import {describe,it,expect} from "vitest";
import {validateOcrImage,LOCAL_OCR_MAX_BYTES,describeOcrSourcePage,isOcrPdf,validateOcrPdf,LOCAL_OCR_PDF_MAX_BYTES} from "../lib/tenders/local-ocr";
function png(w:number,h:number){const b=new ArrayBuffer(24);const d=new DataView(b);[0x89504e47,0x0d0a1a0a,13,0x49484452,w,h].forEach((x,i)=>d.setUint32(i*4,x));return b;}
function jpg(w:number,h:number){const b=new ArrayBuffer(24);const d=new DataView(b);d.setUint16(0,0xffd8);d.setUint16(2,0xffc0);d.setUint16(4,17);d.setUint8(6,8);d.setUint16(7,h);d.setUint16(9,w);return b;}
describe("local OCR bounds",()=>{
 it("validates PNG and JPEG header dimensions before decoding",()=>{expect(validateOcrImage(png(100,200))).toEqual({width:100,height:200});expect(validateOcrImage(jpg(100,200))).toEqual({width:100,height:200});});
 it("rejects invalid signatures and dangerous dimensions",()=>{for(const x of [png(0,200),png(5000,100),png(2001,2000),jpg(2001,2000),new ArrayBuffer(24),new ArrayBuffer(LOCAL_OCR_MAX_BYTES+1)])expect(()=>validateOcrImage(x)).toThrow();});
});

it("marks manually declared page provenance, never PDF extraction",()=>{
 expect(describeOcrSourcePage("","")).toBe("obraz 1/1");
 expect(describeOcrSourcePage("2","5")).toContain("2/5 (numer podany ręcznie)");
 expect(describeOcrSourcePage("3","")).toContain("3/?");
 for(const [a,b] of [["","5"],["2","1"],["0","1"],["2.5","4"],["10001",""]])expect(()=>describeOcrSourcePage(a,b)).toThrow();
});

it("validates PDF signature, bounded bytes and explicitly selected page",()=>{
 const good=new TextEncoder().encode("%PDF-1.7\n").buffer;
 expect(isOcrPdf({name:"scan.PDF",type:""})).toBe(true);
 expect(isOcrPdf({name:"scan",type:"application/pdf"})).toBe(true);
 expect(isOcrPdf({name:"scan.png",type:"image/png"})).toBe(false);
 expect(validateOcrPdf(good,"2")).toBe(2);
 for(const page of ["","-1","0","201","2.5","1e2"])expect(()=>validateOcrPdf(good,page)).toThrow();
 expect(()=>validateOcrPdf(new ArrayBuffer(24),"1")).toThrow();
 expect(()=>validateOcrPdf(new ArrayBuffer(LOCAL_OCR_PDF_MAX_BYTES+1),"1")).toThrow();
});
