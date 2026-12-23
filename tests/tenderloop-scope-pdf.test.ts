import {describe,it,expect} from "vitest";
import {PDFDocument,StandardFonts} from "pdf-lib";
import {parseScopePdf,readPdfScopeMapping} from "../lib/tenders/scope-pdf";
const mapping={page:1,first:2,last:3,cuts:[12,70,82,100]};
async function actualFixture(kind:"valid"|"split"|"blank"|"cross"="valid"){
 const doc=await PDFDocument.create(),page=doc.addPage([600,800]),font=await doc.embedFont(StandardFonts.Helvetica);
 const row=(y:number,values:string[])=>values.forEach((value,i)=>{if(value)page.drawText(value,{x:[15,80,430,500][i],y,size:10,font});});
 if(kind!=="blank"){
  row(760,["Pos","Description","Unit","Qty"]);
  row(740,["1.1",kind==="cross"?"A".repeat(80):"Pipe PE100","m","15.25"]);
  row(720,["1.2",kind==="split"?"":"Installation","szt","2"]);
 }
 return Buffer.from(await doc.save());
}
describe("actual PDF scope preview",()=>{
 it("extracts explicit coordinate mapped rows from real PDF bytes",async()=>{const r=await parseScopePdf(await actualFixture(),"BOQ.pdf",mapping);expect(r.rows).toEqual([{label:"Pipe PE100",unit:"m",quantity:15.25,reference:"BOQ.pdf / str. 1 / wiersz tekstu 2 / poz. 1.1"},{label:"Installation",unit:"szt",quantity:2,reference:"BOQ.pdf / str. 1 / wiersz tekstu 3 / poz. 1.2"}]);expect(r.lineCount).toBe(3);});
 it("fails closed on missing/split, cross-column or scan",async()=>{for(const kind of ["split","cross","blank"] as const)await expect(parseScopePdf(await actualFixture(kind),"BOQ.pdf",mapping)).rejects.toThrow();});
 it("validates boundaries and page range",async()=>{expect(()=>readPdfScopeMapping(new URLSearchParams({page:"1",first:"1",last:"2",cuts:"12,70,70,100"}))).toThrow();await expect(parseScopePdf(await actualFixture(),"BOQ.pdf",{...mapping,page:2})).rejects.toThrow();});
 it("rejects headers and non-PDF input",async()=>{await expect(parseScopePdf(await actualFixture(),"BOQ.pdf",{...mapping,first:1})).rejects.toThrow();await expect(parseScopePdf(Buffer.from("test"),"BOQ.pdf",mapping)).rejects.toThrow();});
});
