import {getDocumentProxy} from "unpdf";
import {parseScopeCsv,scopeTemplateHeader,type ImportedScopeRow} from "./scope-import";
import {MAX_SCOPE_XLSX_BYTES} from "./scope-workbook";
export type PdfScopeMapping={page:number;first:number;last:number;cuts:number[]};
type Fragment={x:number;y:number;width:number;text:string};
export type PdfScopePreview={rows:ImportedScopeRow[];fileName:string;page:number;pageCount:number;lineCount:number;selectedLines:string[]};
function fail(message:string):never{throw new Error(message);}
export function readPdfScopeMapping(p:URLSearchParams):PdfScopeMapping{
 const pick=(key:string)=>{if(p.getAll(key).length!==1)fail("Każde pole mapowania musi wystąpić dokładnie raz.");return p.get(key)??"";};
 const int=(k:string)=>{const s=pick(k);if(!/^\d{1,4}$/.test(s))fail("Wpisz numery strony i wierszy.");return Number(s);};
 const page=int("page"),first=int("first"),last=int("last");const raw=pick("cuts").split(/\s*,\s*/);
 if(raw.length!==4||raw.some(x=>!/^\d{1,3}(?:\.\d{1,2})?$/.test(x)))fail("Podaj cztery granice kolumn (% szerokości strony). ");
 const cuts=raw.map(Number);if(cuts.some((x,i)=>x<=0||x>100||i>0&&x-cuts[i-1]<1))fail("Granice kolumn muszą rosnąć, od 0 do 100%.");
 if(page<1||page>20||first<1||last<first||last>500||last-first+1>200)fail("Wybierz jedną stronę 1–20 i maksymalnie 200 widocznych wierszy.");
 return {page,first,last,cuts};
}
const escapeCsv=(x:string)=>'"'+x.replace(/"/g,'""')+'"';
/** Coordinate mapping only; no OCR or guessed continuation lines.*/
export function normalizePdfScope(fragments:Fragment[],width:number,height:number,name:string,m:PdfScopeMapping,pageCount:number):PdfScopePreview{
 if(!Number.isFinite(width)||width<=0||!Number.isFinite(height)||height<=0||fragments.length>12000)fail("Niestandardowa lub zbyt złożona strona PDF.");
 const lines:{y:number;parts:Fragment[]}[]=[];
 for(const f of [...fragments].sort((a,b)=>a.y-b.y||a.x-b.x)){
  if(!f.text.trim())continue;if(![f.x,f.y,f.width].every(Number.isFinite)||f.x<0||f.x+f.width>width+1||f.y<0||f.y>height+1||f.width<=0||f.text.length>2000||/[\u0000-\u001f]/u.test(f.text))fail("Niejednoznaczne położenie tekstu na stronie.");
  const prev=lines.at(-1);if(prev&&Math.abs(prev.y-f.y)<=2)prev.parts.push(f);else lines.push({y:f.y,parts:[f]});
 }
 if(m.last>lines.length)fail(`Na stronie wykryto ${lines.length} wierszy tekstu. Wybrany zakres wykracza poza stronę.`);
 const csv=[scopeTemplateHeader],selectedLines:string[]=[];const seen=new Set<string>();
 const boundaries=[0,...m.cuts.map(v=>v*width/100)];
 for(let i=m.first-1;i<m.last;i++){
  const parts=lines[i].parts.sort((a,b)=>a.x-b.x),cells:string[][]=[[],[],[],[]];let previousEnd=-1;
  for(const f of parts){if(f.x<previousEnd-1)fail(`Strona ${m.page}, wiersz ${i+1}: nakładające się fragmenty.`);previousEnd=f.x+f.width;
   if(f.x>=boundaries[4])continue;
   const col=boundaries.findIndex((b,j)=>j>0&&f.x<b)-1;
   if(col<0||col>3||f.x+f.width>boundaries[col+1]+0.25)fail(`Strona ${m.page}, wiersz ${i+1}: fragment przecina granicę kolumny.`);
   cells[col].push(f.text.trim());
  }
  const [pos,label,unit,q]=cells.map(c=>c.join(" ").trim());
  if(!/^\d{1,5}(?:[.]\d{1,5}){0,4}[.]?$/.test(pos)||!label||!unit||!/^[\p{L}0-9²³^./()%-]{1,24}$/u.test(unit)||!/^\d+(?:[,.]\d{1,4})?$/.test(q))fail(`Strona ${m.page}, wiersz ${i+1}: niepełna lub niejednoznaczna pozycja. Wymagane: numer, opis, j.m., ilość w jednym wierszu; nie łączymy wierszy.`);
  const normalizedPos=pos.replace(/\.$/,"");if(seen.has(normalizedPos))fail(`Powtórzony numer pozycji ${pos}.`);seen.add(normalizedPos);
  const ref=`${name} / str. ${m.page} / wiersz tekstu ${i+1} / poz. ${pos}`;
  csv.push([label,unit,q,ref].map(escapeCsv).join(";"));selectedLines.push(`${i+1}: ${pos} | ${label} | ${unit} | ${q}`);
 }
 const parsed=parseScopeCsv(csv.join("\n"));if(parsed.errors.length)fail(parsed.errors.join(" ").slice(0,2000));
 return {rows:parsed.rows,fileName:name,page:m.page,pageCount,lineCount:lines.length,selectedLines};
}
export async function parseScopePdf(bytes:Buffer,name:string,m:PdfScopeMapping):Promise<PdfScopePreview>{
 if(!name||name.length>100||/[\\/\u0000-\u001f\u007f]/u.test(name)||!name.toLowerCase().endsWith(".pdf"))fail("Wybierz plik .pdf z bezpieczną nazwą do 100 znaków.");
 if(!bytes.length||bytes.length>MAX_SCOPE_XLSX_BYTES||bytes.subarray(0,5).toString()!=="%PDF-")fail("Wybierz prawidłowy PDF do 2 MB.");
 const mapping=readPdfScopeMapping(new URLSearchParams({page:String(m.page),first:String(m.first),last:String(m.last),cuts:m.cuts.join(",")}));
 const pdf=await getDocumentProxy(new Uint8Array(bytes));
 try{
  if(pdf.numPages>20||mapping.page>pdf.numPages)fail("PDF musi mieć maksymalnie 20 stron; wybierz istniejącą stronę.");
  const page=await pdf.getPage(mapping.page),view=page.getViewport({scale:1});
  if(view.rotation!==0||view.width>4000||view.height>4000)fail("Obrócona albo niestandardowo duża strona; użyj XLSX/CSV.");
  const content=await page.getTextContent();const fragments:Fragment[]=[];
  for(const item of content.items){if(!("str" in item)||!item.str.trim())continue;const t=item.transform;
   if(Math.abs(t[1])>0.01||Math.abs(t[2])>0.01||t[0]<=0||t[3]<=0||item.dir!=="ltr")fail("Obrócony tekst PDF; użyj XLSX/CSV.");
   const [x,y]=view.convertToViewportPoint(t[4],t[5]);fragments.push({x,y,width:item.width,text:item.str});
  }
  if(!fragments.length)fail("Brak warstwy tekstowej: skan wymaga osobnego OCR i kontroli obmiarów.");
  return normalizePdfScope(fragments,view.width,view.height,name,mapping,pdf.numPages);
 }finally{await pdf.loadingTask.destroy();}
}
