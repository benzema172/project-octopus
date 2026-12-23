import {read,utils,type CellObject} from "xlsx";
import {parseSecureZip} from "../documents/secure-zip";
import {parseScopeCsv,scopeTemplateHeader,type ImportedScopeRow} from "./scope-import";
export const MAX_SCOPE_XLSX_BYTES=2*1024*1024;
const MAX_INFLATED=16*1024*1024,MAX_ROWS=750,MAX_SHEET_ROWS=5000,MAX_SHEET_COLS=128;
export type ScopeMapping={sheet:string;first:number;last:number;description:string;unit:string;quantity:string;reference:string};
function fail(message:string):never{throw new Error(message);}
export function readScopeMapping(p:URLSearchParams):ScopeMapping{
 const pick=(key:string)=>{if(p.getAll(key).length!==1)fail("Każde pole mapowania musi wystąpić dokładnie raz.");return p.get(key)??"";};
 const sheet=pick("sheet"),firstRaw=pick("first"),lastRaw=pick("last"),cols=["description","unit","quantity","reference"].map(k=>pick(k).toUpperCase());
 if(!sheet.trim()||sheet.length>31||/[\u0000-\u001f]/u.test(sheet)||!/^\d{1,4}$/.test(firstRaw)||!/^\d{1,4}$/.test(lastRaw))fail("Podaj dokładną nazwę arkusza i zakres numerów wierszy.");
 const first=Number(firstRaw),last=Number(lastRaw);
 if(first<1||last<first||last>MAX_SHEET_ROWS||last-first+1>MAX_ROWS)fail("Wybierz od 1 do 750 wierszy w zakresie 1–5000.");
 if(cols.some(c=>!/^[A-Z]{1,2}$/.test(c)||utils.decode_col(c)>=MAX_SHEET_COLS)||new Set(cols).size!==4)fail("Wybierz cztery różne kolumny od A do DX.");
 return {sheet,first,last,description:cols[0],unit:cols[1],quantity:cols[2],reference:cols[3]};
}
function checkedWorkbook(bytes:Buffer){
 if(!bytes.length||bytes.length>MAX_SCOPE_XLSX_BYTES)fail("Plik XLSX musi mieć maksymalnie 2 MB.");
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){e=i;break;}
 if(e<0)fail("Oczekiwano prawidłowego kontenera XLSX.");
 const count=bytes.readUInt16LE(e+10);let offset=bytes.readUInt32LE(e+16),total=0;
 if(count>100||offset>=e)fail("Zbyt duży kontener XLSX.");
 for(let i=0;i<count;i++){
  if(offset+46>e||bytes.readUInt32LE(offset)!==0x02014b50)fail("Uszkodzony katalog XLSX.");
  total+=bytes.readUInt32LE(offset+24);if(total>MAX_INFLATED)fail("XLSX po rozpakowaniu przekracza 16 MB.");
  offset+=46+bytes.readUInt16LE(offset+28)+bytes.readUInt16LE(offset+30)+bytes.readUInt16LE(offset+32);
 }
 if(offset!==e)fail("Niespójny katalog XLSX.");
 let parts:ReturnType<typeof parseSecureZip>;try{parts=parseSecureZip(bytes);}catch{fail("Niebezpieczny lub uszkodzony kontener XLSX.");}
 const entries=new Map(parts.entries.map(x=>[x.path,x.bytes]));
 if(!entries.has("[Content_Types].xml")||!entries.has("xl/workbook.xml"))fail("Kontener nie jest skoroszytem XLSX.");
 if([...entries.keys()].some(n=>/vbaProject|(?:^|\/)embeddings\/|(?:^|\/)externalLinks\/|\.bin$/i.test(n)))fail("Makra, osadzone pliki i zewnętrzne połączenia nie są obsługiwane.");
 for(const [name,part] of entries)if(/\.xml$|\.rels$/i.test(name)&&/<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External["']/i.test(part.toString("utf8")))fail("Niedozwolona deklaracja XML lub połączenie zewnętrzne.");
 return entries;
}
const escapeCsv=(v:string)=>'"'+v.replace(/"/g,'""')+'"';
function textCell(cell:CellObject|undefined,coordinate:string,allowNumber:boolean,formatted=false):string {
 if(!cell||cell.v==null||cell.v==="")return "";
 if(cell.f||cell.F||cell.t==="e"||cell.t==="b"||cell.t==="d"||(!allowNumber&&cell.t==="n")||!["s","str","n"].includes(cell.t??""))fail("Komórka "+coordinate+": wymagane dane tekstowe lub liczba, bez formuł.");
 const out=String(formatted&&cell.t==="n"&&cell.w!=null?cell.w:cell.v).trim();
 if(/[\u0000-\u001f\u007f]/u.test(out))fail("Komórka "+coordinate+": niedozwolone znaki kontrolne.");
 return out;
}
/** Strict, user-defined cell mapping. No prices or formulas are imported. */
export function parseScopeWorkbook(file:Buffer,name:string,mapping:ScopeMapping):{rows:ImportedScopeRow[];fileName:string;sheet:string;skippedBlankRows:number}{
 if(!name||name.length>100||/[\\/\u0000-\u001f\u007f]/u.test(name)||!name.toLowerCase().endsWith(".xlsx"))fail("Wybierz plik .xlsx z bezpieczną nazwą do 100 znaków.");
 // Revalidate all callers, not just HTTP.
 const validated=readScopeMapping(new URLSearchParams(Object.entries(mapping).map(([k,v])=>[k,String(v)])));
 checkedWorkbook(file);
 const wb=read(file,{type:"buffer",sheetRows:MAX_SHEET_ROWS+1,bookVBA:false,cellFormula:true,cellDates:true,sheets:validated.sheet});
 if(!wb.SheetNames.includes(validated.sheet)||!Object.hasOwn(wb.Sheets,validated.sheet))fail("Nie znaleziono dokładnie podanej nazwy arkusza.");
 const sheet=wb.Sheets[validated.sheet];
 if(!sheet?.["!ref"])fail("Arkusz nie zawiera danych.");
 const range=utils.decode_range(sheet["!fullref"]??sheet["!ref"]);
 if(range.e.r>=MAX_SHEET_ROWS||range.e.c>=MAX_SHEET_COLS)fail("Arkusz przekracza 5000 wierszy lub 128 kolumn.");
 if(validated.last>range.e.r+1)fail("Zakres wykracza poza zapisane dane arkusza.");
 const lines=[scopeTemplateHeader];let skippedBlankRows=0;
 const columns=[validated.description,validated.unit,validated.quantity,validated.reference];
 for(let i=validated.first;i<=validated.last;i++){
  const addresses=columns.map(c=>c+i);
  if(addresses.some(a=>sheet[a]?.f||sheet[a]?.F))fail("Wiersz "+i+": formuły w mapowanych kolumnach są niedozwolone, wklej ich wartości w Excelu.");
  const [label,unit,q,ref]=addresses.map((a,j)=>textCell(sheet[a],a,j>=2,j===3));
  if(!label&&!unit&&!q&&!ref){skippedBlankRows++;continue;}
  if(!label||!unit||!q||!ref)fail("Wiersz "+i+": niepełny opis, jednostka, ilość lub numer pozycji.");
  const source=`${name} / ${validated.sheet} / wiersz ${i} / poz. ${ref}`;
  if(source.length>250)fail("Wiersz "+i+": odwołanie przekracza 250 znaków.");
  lines.push([label,unit,q,source].map(escapeCsv).join(";"));
 }
 const result=parseScopeCsv(lines.join("\n"));if(result.errors.length)fail(result.errors.join(" ").slice(0,2000));
 return {rows:result.rows,fileName:name,sheet:validated.sheet,skippedBlankRows};
}
export async function readScopeUpload(request:Request){
 const len=request.headers.get("content-length");if(len&&(!/^\d+$/.test(len)||Number(len)>MAX_SCOPE_XLSX_BYTES))fail("Plik przekracza 2 MB.");
 if(request.headers.get("content-type")!=="application/octet-stream"||!request.body)fail("Oczekiwano jednego pliku binarnego XLSX lub PDF.");
 const r=request.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await r.read();if(done)break;total+=value.length;if(total>MAX_SCOPE_XLSX_BYTES){await r.cancel();fail("Plik przekracza 2 MB.");}parts.push(value);}}finally{r.releaseLock();}
 return Buffer.concat(parts,total);
}
