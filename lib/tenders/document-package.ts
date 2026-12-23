import {createHash} from "node:crypto";
import {parseSecureZip} from "../documents/secure-zip";
import {validateFileSignature} from "../r2/file-signature";
import {extractTenderFile,intakeFilename,MAX_TENDER_INTAKE_BYTES,TenderIntakeError} from "./document-intake";

export const PACKAGE_MAX_ITEMS=24;
export const PACKAGE_MAX_EXPANDED_BYTES=12*1024*1024;
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
function reject(message:string):never {throw new TenderIntakeError(message);}
// Enforce smaller package limits *before* the shared ZIP parser inflates entries.
function preflight(bytes:Buffer){
 if(bytes.length<22||bytes.length>MAX_TENDER_INTAKE_BYTES)reject("ZIP musi mieć maks. 2 MB i prawidłowy katalog.");
 let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){e=i;break;}
 if(e<0)reject("Nie znaleziono katalogu ZIP.");
 const count=bytes.readUInt16LE(e+10);let offset=bytes.readUInt32LE(e+16),total=0;
 if(count>PACKAGE_MAX_ITEMS||offset>=e||offset+bytes.readUInt32LE(e+12)!==e)reject("Paczka przekracza 24 wpisy lub ma nieprawidłowy katalog.");
 for(let i=0;i<count;i++){
  if(offset+46>e||bytes.readUInt32LE(offset)!==0x02014b50)reject("Uszkodzony katalog ZIP.");
  const size=bytes.readUInt32LE(offset+24);total+=size;
  if(total>PACKAGE_MAX_EXPANDED_BYTES)reject("Paczka przekracza 12 MB po rozpakowaniu.");
  offset+=46+bytes.readUInt16LE(offset+28)+bytes.readUInt16LE(offset+30)+bytes.readUInt16LE(offset+32);
 }
 if(offset!==e)reject("Niespójny katalog ZIP.");
}
export type PackageItem={path:string;name:string;sha256:string;size:number;status:"candidate"|"skipped";reason:string|null};
function validated(bytes:Buffer){
 preflight(bytes);
 const zip=parseSecureZip(bytes);
 const entries=zip.entries.map(entry=>{
  let reason:string|null=null;
  if(entry.path.length>250)reason="Ścieżka przekracza limit tytułu dokumentu.";
  else if(entry.uncompressedBytes>MAX_TENDER_INTAKE_BYTES)reason="Dokument przekracza 2 MB; odczytaj osobno po podziale.";
  else if(!entry.uncompressedBytes)reason="Pusty plik.";
  else try{intakeFilename(entry.fileName);reason=validateFileSignature(entry.fileName,"",entry.bytes);}catch{reason="Nieobsługiwany format, zagnieżdżone archiwum lub niebezpieczna nazwa.";}
  const item:PackageItem={path:entry.path,name:entry.fileName,sha256:entry.sha256,size:entry.uncompressedBytes,status:reason?"skipped":"candidate",reason};
  return {item,bytes:entry.bytes};
 });
 return {archiveSha256:hash(bytes),entries,ignored:zip.ignoredEntries};
}
export function packageInventory(bytes:Buffer){
 const p=validated(bytes);
 return {archiveSha256:p.archiveSha256,items:p.entries.map(e=>e.item),ignored:p.ignored};
}
// Recheck exact archive and member identities on each read-only request; no JS/client-supplied bytes become trusted.
export async function previewPackageMember(bytes:Buffer,archiveSha256:string,path:string,sha256:string){
 const p=validated(bytes);
 if(p.archiveSha256!==archiveSha256)reject("Paczka zmieniła się. Odczytaj spis ponownie.");
 const e=p.entries.find(x=>x.item.path===path&&x.item.sha256===sha256);
 if(!e||e.item.status!=="candidate")reject("Wybrany dokument nie jest zgodny ze spisem odczytanej paczki.");
 const preview=await extractTenderFile(e.item.name,e.bytes);
 return {...preview,path:e.item.path,archiveSha256:p.archiveSha256};
}
