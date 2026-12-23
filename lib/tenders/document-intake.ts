import { createHash } from "node:crypto";
import { parseSecureZip } from "../documents/secure-zip";
import { readWordDocument } from "../documents/word-tables";
import { validateFileSignature } from "../r2/file-signature";
import { createRequire } from "node:module";

export const MAX_TENDER_INTAKE_BYTES=2*1024*1024;
export const MAX_TENDER_EXCERPT=16_000;
export const MAX_TENDER_PDF_PAGES=20;
const MAX_INFLATED=16*1024*1024;
const requireNode=createRequire(import.meta.url);
export class TenderIntakeError extends Error {}
function reject(message:string):never {throw new TenderIntakeError(message);}
export function intakeFilename(value:string){if(typeof value!=="string"||value.length>240||/[\\/\u0000-\u001f\u007f]/u.test(value)||!(/\.(pdf|docx|xlsx|txt|csv)$/i.test(value)))reject("Wybierz PDF, DOCX, XLSX, TXT albo CSV (jedna bezpieczna nazwa pliku).");return value.trim();}
// Check the central directory's declared size before the shared validator inflates anything.
function checkedOffice(bytes:Buffer,extension:string){
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){e=i;break;}
 if(e<0)reject("Uszkodzony kontener Office.");
 const count=bytes.readUInt16LE(e+10);let offset=bytes.readUInt32LE(e+16),total=0;
 if(count>100||offset>=e)reject("Zbyt duży kontener Office.");
 for(let i=0;i<count;i++){
  if(offset+46>e||bytes.readUInt32LE(offset)!==0x02014b50)reject("Uszkodzony katalog Office.");
  const size=bytes.readUInt32LE(offset+24);total+=size;if(size>MAX_INFLATED||total>MAX_INFLATED)reject("Office po rozpakowaniu przekracza 16 MB.");
  offset+=46+bytes.readUInt16LE(offset+28)+bytes.readUInt16LE(offset+30)+bytes.readUInt16LE(offset+32);
 }
 if(offset!==e)reject("Niespójny katalog Office.");
 const zip=parseSecureZip(bytes),parts=new Map(zip.entries.map(x=>[x.path,x.bytes]));
 if(!parts.has("[Content_Types].xml")||!parts.has(extension==="docx"?"word/document.xml":"xl/workbook.xml"))reject("Kontener nie jest zadeklarowanym typem Office.");
 if([...parts.keys()].some(n=>/vbaProject|(?:^|\/)embeddings\/|\.bin$/i.test(n)))reject("Dokument zawiera makra lub osadzone pliki — import wyłączony.");
 for(const [name,part] of parts)if(/\.xml$|\.rels$/i.test(name)&&/<!DOCTYPE|<!ENTITY/i.test(part.toString("utf8")))reject("Niedozwolona deklaracja XML.");
 return parts;
}
function clean(text:string){return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").trim();}
export async function extractTenderFile(name:string,bytes:Buffer){
 name=intakeFilename(name);if(!bytes.length||bytes.length>MAX_TENDER_INTAKE_BYTES)reject("Plik pusty lub większy niż 2 MB.");
 const signature=validateFileSignature(name,"",bytes);if(signature)reject(signature);
 const type=name.split(".").at(-1)!.toLowerCase();let text="",truncated=false,missingPages=0,readPages:number|null=null;
 if(type==="pdf"){
  const {getDocumentProxy,extractText}=await import("unpdf");const pdf=await getDocumentProxy(new Uint8Array(bytes));
  try {if(pdf.numPages>MAX_TENDER_PDF_PAGES)reject("PDF przekracza 20 stron — podziel go na części.");readPages=pdf.numPages;
   const extracted=await extractText(pdf);text=extracted.text.map((page,i)=>{const body=clean(page);if(!body)missingPages++;return body?`[Strona ${i+1}]\n${body}`:"";}).filter(Boolean).join("\n\n");
  } finally {await pdf.loadingTask.destroy();}
 } else if(type==="docx"){
  const parts=checkedOffice(bytes,type);text=readWordDocument(p=>parts.get(p)?.toString("utf8")).text;
 } else if(type==="xlsx"){
  checkedOffice(bytes,type);const XLSX=requireNode("xlsx") as typeof import("xlsx");const workbook=XLSX.read(bytes,{type:"buffer",sheetRows:100,bookVBA:false,cellFormula:false});
  if(workbook.SheetNames.length>20)truncated=true;
  const lines:string[]=[];let cells=0;for(const name of workbook.SheetNames.slice(0,20)){
   const sheet=workbook.Sheets[name];if(!sheet)continue;if(sheet["!fullref"]&&sheet["!fullref"]!==sheet["!ref"])truncated=true;
   lines.push(`[Arkusz: ${name}]`);for(const address of Object.keys(sheet)){if(address.startsWith("!"))continue;if(++cells>3000){truncated=true;break;}const value=sheet[address];if(value?.v!=null)lines.push(`${address}: ${String(value.w??value.v).slice(0,300)}`);}
   if(cells>3000)break;
  }text=lines.join("\n");truncated=true; // bounded cell view is not a full workbook extraction
 }else {try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{reject("Tekst musi być zapisany w UTF-8.");}}
 text=clean(text);if(!text||!/[\p{L}\p{N}]/u.test(text))reject("Nie odczytano tekstu. Skan lub obraz wymaga OCR; nie zapisano fikcyjnego wyniku.");
 truncated ||=text.length>MAX_TENDER_EXCERPT;return {name,sha256:createHash("sha256").update(bytes).digest("hex"),text:text.slice(0,MAX_TENDER_EXCERPT),truncated,missingPages,readPages,type};
}
export async function readTenderUpload(request:Request){
 const len=request.headers.get("content-length");if(len&&(!/^\d+$/.test(len)||Number(len)>MAX_TENDER_INTAKE_BYTES))reject("Plik przekracza 2 MB.");
 if(request.headers.get("content-type")!=="application/octet-stream"||!request.body)reject("Oczekiwano jednego pliku binarnego.");
 const reader=request.body.getReader(),parts:Uint8Array[]=[];let total=0;try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_TENDER_INTAKE_BYTES){await reader.cancel();reject("Plik przekracza 2 MB.");}parts.push(value);}}finally{reader.releaseLock();}return Buffer.concat(parts,total);
}
