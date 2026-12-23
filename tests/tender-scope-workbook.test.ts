import {expect,it} from "vitest";
import {utils,write} from "xlsx";
import {parseScopeWorkbook,readScopeMapping,readScopeUpload} from "../lib/tenders/scope-workbook";
const mapping={sheet:"Przedmiar",first:3,last:5,description:"B",unit:"C",quantity:"D",reference:"A"};
function workbook(formula=false){
 const sheet=utils.aoa_to_sheet([["PRZEDMIAR ROBÓT"],["Poz.","Opis","j.m.","Ilość","Cena"],["KNR 2-01 0206","Wykopy mechaniczne","m³",28.625,2980],[],["KNR 2-18 0408","Rura PE100 DN110","m","12,5000",100]]);
 if(formula)sheet.D3={t:"n",v:28.625,f:"1+2"};
 const b=utils.book_new();utils.book_append_sheet(b,sheet,"Przedmiar");return Buffer.from(write(b,{bookType:"xlsx",type:"buffer"}));
}
it("reads actual XLSX explicit mapping in Polish, no prices and full file/sheet/row provenance",()=>{
 const r=parseScopeWorkbook(workbook(),"ZP 14.xlsx",mapping);
 expect(r.skippedBlankRows).toBe(1);
 expect(r.rows).toEqual([{label:"Wykopy mechaniczne",unit:"m³",quantity:28.625,reference:"ZP 14.xlsx / Przedmiar / wiersz 3 / poz. KNR 2-01 0206"},{label:"Rura PE100 DN110",unit:"m",quantity:12.5,reference:"ZP 14.xlsx / Przedmiar / wiersz 5 / poz. KNR 2-18 0408"}]);
});
it("fails atomically on formula, invalid workbook, wrong sheet/range/name and duplicate columns",()=>{
 expect(()=>parseScopeWorkbook(workbook(true),"P.xlsx",mapping)).toThrow(/formuły/);
 expect(()=>parseScopeWorkbook(Buffer.from("garbage"),"P.xlsx",mapping)).toThrow();
 expect(()=>parseScopeWorkbook(workbook(),"P.xlsx",{...mapping,sheet:"Nie ma"})).toThrow();
 expect(()=>parseScopeWorkbook(workbook(),"P.xlsx",{...mapping,last:6})).toThrow();
 expect(()=>parseScopeWorkbook(workbook(),"../P.xlsx",mapping)).toThrow();
 expect(()=>parseScopeWorkbook(workbook(),"P.xlsx",{...mapping,unit:"B"})).toThrow();
 expect(()=>readScopeMapping(new URLSearchParams("sheet=X&first=1&last=800&description=A&unit=B&quantity=C&reference=D"))).toThrow();
});
it("bounds incoming binary before parse",async()=>{
 const raw=Buffer.alloc(2*1024*1024+1);
 await expect(readScopeUpload(new Request("https://example.test",{method:"POST",headers:{"content-type":"application/octet-stream"},body:raw}))).rejects.toThrow(/2 MB/);
});
