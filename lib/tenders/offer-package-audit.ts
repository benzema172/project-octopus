import type {SwzTaskBook} from "./swz-document-tasks";
import {validPurchaseDate} from "./material-purchase-basis";

export const OFFER_FILE_LIMIT=40,OFFER_FILE_BYTES=20*1024*1024,OFFER_TOTAL_BYTES=100*1024*1024;
export const OFFER_FORMATS=["pdf","docx","xlsx","xml","txt","csv","png","jpg"] as const;
export type OfferFormat=typeof OFFER_FORMATS[number];
export type OfferFile={id:string;name:string;size:number;sha256:string;format:OfferFormat|null;problem:string|null};
export type FileReview={validity:"unknown"|"not_required"|"dated";validUntil:string;validityBasis:string};
export type TaskReview={files:string[];formats:OfferFormat[];formatBasis:string;contentConfirmed:boolean};
export const emptyFileReview=():FileReview=>({validity:"unknown",validUntil:"",validityBasis:""});
export const emptyTaskReview=():TaskReview=>({files:[],formats:[],formatBasis:"",contentConfirmed:false});
const decoder=new TextDecoder("utf-8",{fatal:true});
const ascii=(b:Uint8Array)=>new TextDecoder().decode(b);
const starts=(b:Uint8Array,s:number[])=>b.length>=s.length&&s.every((v,i)=>b[i]===v);
const nameSafe=(n:string)=>n.length>0&&n.length<=250&&!/[\\/\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(n)&&n!=="."&&n!=="..";
const ext=(n:string)=>n.split(".").at(-1)?.toLowerCase()==="jpeg"?"jpg":n.split(".").at(-1)?.toLowerCase();
// ZIP container metadata inspection only. No inflate, execution or remote content.
// Reject ambiguous/truncated directories, unsafe paths, overlapping payloads and encrypted members.
export function officeContainer(bytes:Uint8Array):"docx"|"xlsx"|null {
 if(bytes.length<22||!starts(bytes,[80,75,3,4]))return null;
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=(p:number)=>v.getUint16(p,true),u32=(p:number)=>v.getUint32(p,true);
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break;}
 if(e<0||u16(e+4)||u16(e+6)||u16(e+8)!==u16(e+10))return null;
 const count=u16(e+10),start=u32(e+16),length=u32(e+12);
 if(!count||count>1000||start+length!==e)return null;
 let p=start,total=0;const paths=new Set<string>(),ranges:[number,number][]=[];
 for(let i=0;i<count;i++){
  if(p+46>e||u32(p)!==0x02014b50)return null;
  const flags=u16(p+8),method=u16(p+10),compressed=u32(p+20),size=u32(p+24),nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),local=u32(p+42),next=p+46+nl+xl+cl;
  if(flags&0x2041||![0,8].includes(method)||u16(p+34)||!nl||nl>500||next>e||local+30>start||u32(local)!==0x04034b50)return null;
  const raw=bytes.subarray(p+46,p+46+nl);let path:string;try{path=decoder.decode(raw);}catch{return null;}
  if(path.startsWith("/")||/[\\:\x00-\x1f]/u.test(path)||path.split("/").some(x=>x===".."||x===".")||paths.has(path.toLowerCase()))return null;
  const ln=u16(local+26),lx=u16(local+28),begin=local+30+ln+lx,end=begin+compressed;
  if(ln!==nl||u16(local+6)!==flags||u16(local+8)!==method||end>start||!raw.every((x,j)=>bytes[local+30+j]===x)||(!(flags&8)&&(u32(local+14)!==u32(p+16)||u32(local+18)!==compressed||u32(local+22)!==size))||method===0&&compressed!==size)return null;
  let recordEnd=end;if(flags&8){if(end+12>start)return null;const desc=u32(end)===0x08074b50?end+4:end;if(desc+12>start||u32(desc)!==u32(p+16)||u32(desc+4)!==compressed||u32(desc+8)!==size)return null;recordEnd=desc+12;}
  total+=size;if(total>100*1024*1024)return null;
  ranges.push([local,recordEnd]);paths.add(path.toLowerCase());p=next;
 }
 ranges.sort((a,b)=>a[0]-b[0]);if(p!==e||ranges.some((r,i)=>i>0&&r[0]<ranges[i-1][1])||!paths.has("[content_types].xml")||!paths.has("_rels/.rels"))return null;
 const word=paths.has("word/document.xml"),excel=paths.has("xl/workbook.xml");
 if(word===excel||[...paths].some(s=>s.endsWith("vbaproject.bin")))return null;
 return word?"docx":"xlsx";
}
export function identifyOfferFormat(name:string,bytes:Uint8Array):{format:OfferFormat|null;problem:string|null}{
 if(!nameSafe(name)||!bytes.length)return {format:null,problem:"Pusta zawartość lub niedozwolona nazwa."};
 const e=ext(name);let found:OfferFormat|null=null;
 if(starts(bytes,[37,80,68,70,45])&&/^%PDF-\d\.\d/.test(ascii(bytes.subarray(0,12)))&&/%%EOF\s*$/.test(ascii(bytes.subarray(Math.max(0,bytes.length-4096)))))found="pdf";
 else if(starts(bytes,[80,75,3,4]))found=officeContainer(bytes);
 else if(starts(bytes,[137,80,78,71,13,10,26,10])&&bytes.length>=45&&ascii(bytes.subarray(12,16))==="IHDR"&&ascii(bytes.subarray(bytes.length-8,bytes.length-4))==="IEND")found="png";
 else if(starts(bytes,[255,216,255])&&bytes.length>=10&&bytes[bytes.length-2]===255&&bytes[bytes.length-1]===217)found="jpg";
 else if(["txt","csv","xml"].includes(e??"")){
  try{const t=decoder.decode(bytes).replace(/^\uFEFF/,"").trim();if(t&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(t)){
   // XML shape only, never parse or resolve entities; signed formats require separate review.
   if(e==="xml"&&/^<\??[\p{L}_]/u.test(t)&&/>$/.test(t)&&!/<!(?:DOCTYPE|ENTITY)/i.test(t))found="xml";
   else if(e==="csv"&&t.split(/\r?\n/).some(l=>/[;,\t]/.test(l)))found="csv";
   else if(e==="txt"&&!/^\s*</.test(t))found="txt";
  }}catch{/* Unsupported binary or encoding. */}
 }
 return found&&found===e?{format:found,problem:null}:{format:found,problem:found?"Rozpoznane bajty nie odpowiadają rozszerzeniu: "+found.toUpperCase():"Format niepotwierdzony, uszkodzony lub nieobsługiwany. Sprawdź poza narzędziem."};
}
export function checkOfferFileLimits(files:readonly {name:string;size:number}[]){
 if(!files.length||files.length>OFFER_FILE_LIMIT)return "Wybierz od 1 do 40 plików.";
 if(files.some(f=>!Number.isSafeInteger(f.size)||f.size<=0||f.size>OFFER_FILE_BYTES))return "Każdy plik musi mieć od 1 B do 20 MiB.";
 if(files.reduce((sum,f)=>sum+f.size,0)>OFFER_TOTAL_BYTES)return "Łączna wielkość przekracza 100 MiB.";
 return null;
}
export async function inspectOfferFiles(files:readonly File[]):Promise<OfferFile[]>{
 const invalid=checkOfferFileLimits(files);if(invalid)throw Error(invalid);
 const result:OfferFile[]=[];
 for(const [index,file] of files.entries()){
  const buffer=await file.arrayBuffer();if(buffer.byteLength!==file.size)throw Error("Nie udało się potwierdzić rozmiaru pliku.");
  const sha256=[...new Uint8Array(await crypto.subtle.digest("SHA-256",buffer))].map(x=>x.toString(16).padStart(2,"0")).join("");
  result.push({id:index+":"+sha256,name:file.name,size:file.size,sha256,...identifyOfferFormat(file.name,new Uint8Array(buffer))});
 }return result;
}
const dateInWarsaw=(s:string)=>{const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(s));return ["year","month","day"].map(k=>p.find(x=>x.type===k)?.value).join("-");};
export function auditOfferPackage(book:SwzTaskBook,files:readonly OfferFile[],tasks:Record<string,TaskReview>,fileReviews:Record<string,FileReview>,current:boolean,confirmedList:boolean){
 const date=book.offerAnchor?dateInWarsaw(book.offerAnchor):null;
 const byId=new Map(files.map(f=>[f.id,f])),used=new Set<string>();
 const duplicate=new Set(files.filter(f=>files.some(g=>g.id!==f.id&&(g.sha256===f.sha256||g.name.toLocaleLowerCase("pl-PL")===f.name.toLocaleLowerCase("pl-PL")))).map(f=>f.id));
 const required=book.tasks.filter(t=>t.stage==="offer"),unknown=book.tasks.filter(t=>t.stage==="review");
 const results=required.map(t=>{
  const r=tasks[t.id]??emptyTaskReview(),issues:string[]=[];
  if(!r.files.length)issues.push("Brak przypisanego pliku.");
  if(!r.formats.length||!r.formatBasis.trim())issues.push("Nie potwierdzono dopuszczalnego formatu i odwołania do SWZ.");
  if(!r.contentConfirmed)issues.push("Nie potwierdzono zawartości dokumentu względem wymogu.");
  for(const id of new Set(r.files)){
   const f=byId.get(id);if(!f){issues.push("Wybrany plik nie występuje w bieżącym zestawie.");continue;}used.add(id);
   if(duplicate.has(id))issues.push(f.name+": duplikat nazwy lub identycznej zawartości.");
   if(f.problem||!f.format)issues.push(f.name+": "+(f.problem??"Nieustalony format."));
   else if(!r.formats.includes(f.format))issues.push(f.name+": format poza potwierdzoną listą.");
   const v=fileReviews[id]??emptyFileReview();
   if(v.validity==="unknown"||!v.validityBasis.trim())issues.push(f.name+": ważność lub podstawa nieustalona.");
   else if(v.validity==="dated"){
    if(!validPurchaseDate(v.validUntil)||!date)issues.push(f.name+": brak potwierdzonej daty ważności lub terminu ofert.");
    else if(v.validUntil<date)issues.push(f.name+": dokument wygasa przed terminem ofert.");
   }
  }
  return {id:t.id,label:t.label,issues,ready:issues.length===0};
 });
 const unused=files.filter(f=>!used.has(f.id));
 const ready=current&&!!date&&required.length>0&&unknown.length===0&&confirmedList&&files.length>0&&unused.length===0&&results.every(r=>r.ready);
 return {date,required:required.length,unknown:unknown.length,later:book.tasks.length-required.length-unknown.length,results,unused,ready};
}
