import {documentInventory,type InventoryDocument} from "./document-inventory";
import type {DrawingBatch} from "./drawing-batch-index";
import type {LocalPdfPage} from "./local-pdf-preview";
import {deriveQueueKey} from "./ocr-queue";
import {projectLinkUuid} from "./reviewed-project-links";

const HASH=/^[a-f0-9]{64}$/,MAX_BYTES=1024*1024,MAX_FILES=40,MAX_PAGES=2000;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const int=(x:unknown,a:number,b:number):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=a&&x<=b;
const str=(x:unknown,min:number,max:number):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max&&!/[\x00-\x1f\x7f]/u.test(x);
const hash=(x:unknown):x is string=>typeof x==="string"&&HASH.test(x);
const timestamp=(x:unknown):x is string=>typeof x==="string"&&x.length<=40&&Number.isFinite(Date.parse(x));
const keyOk=(x:unknown):x is string=>typeof x==="string"&&x.length<=16000&&x.startsWith("[")&&x.endsWith("]");
const scopeOk=(s:string)=>s.split("/").length===3&&s.split("/").every(projectLinkUuid);
export const reviewKinds=["tekst","tabela","rysunek","inne"] as const;
export type ReviewKind=typeof reviewKinds[number];
export const reviewOutcomes=["reviewed","unreadable","skipped"] as const;
export type ReviewOutcome=typeof reviewOutcomes[number];
export type PageReview={page:number;kind:ReviewKind;outcome:ReviewOutcome;native:"ready"|"partial"|"empty"|"unavailable";note:string;at:string};
type PageRead={page:number;native:PageReview["native"];at:string};
type PdfFile={kind:"pdf";sha256:string;total:number;reads:PageRead[];pages:PageReview[]};
type OtherFile={kind:"other";sha256:string;outcome:ReviewOutcome;note:string;at:string};
export type ManifestEntry={path:string;file:PdfFile|OtherFile|null};
export type CompletenessProtocol={schema:1;manifest:{source:string;documentKey:string;confirmedAt:string;entries:ManifestEntry[]}|null};
export const emptyProtocol=():CompletenessProtocol=>({schema:1,manifest:null});
function sourceOk(value:unknown):value is string{if(!str(value,8,2000))return false;try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.hash;}catch{return false;}}
function validPath(x:unknown):x is string{return str(x,1,250)&&x===x.normalize("NFC").trim()&&!x.includes("\\")&&!x.includes(":")&&x.split("/").every(s=>s.trim()===s&&s!=="."&&s!==".."&&s.length>0)&&! /\.(zip|7z|rar|tar|gz)$/i.test(x);}
export function parseManifest(input:string):string[]{
 if(input.length>MAX_FILES*251)throw Error("Lista jest za długa.");
 const paths=input.split(/\r?\n/).map(s=>s.normalize("NFC").trim()).filter(Boolean);
 if(!paths.length||paths.length>MAX_FILES||paths.some(p=>!validPath(p))||new Set(paths.map(p=>p.toLocaleLowerCase("pl-PL"))).size!==paths.length)throw Error("Wpisz 1–40 unikalnych plików. Dla archiwów wpisz każdy plik wewnątrz, np. Projekt.zip/Rzut.pdf.");
 return paths;
}
const isPdf=(p:string)=>/\.pdf$/i.test(p);
export function createProtocol(source:string,documentKey:string,list:string,attested:boolean,now=new Date().toISOString()):CompletenessProtocol{
 if(!attested||!sourceOk(source)||!keyOk(documentKey)||!timestamp(now))throw Error("Potwierdź aktualny oficjalny spis i wszystkie pliki wewnątrz archiwów.");
 return {schema:1,manifest:{source,documentKey,confirmedAt:now,entries:parseManifest(list).map(path=>({path,file:null}))}};
}
function validNote(x:unknown,outcome:unknown){return str(x,outcome==="reviewed"?0:5,400);}
function validPage(x:unknown,total:number):x is PageReview{
 return obj(x)&&int(x.page,1,total)&&reviewKinds.includes(x.kind as ReviewKind)&&reviewOutcomes.includes(x.outcome as ReviewOutcome)&&["ready","partial","empty","unavailable"].includes(String(x.native))&&validNote(x.note,x.outcome)&&timestamp(x.at);
}
export function readProtocol(raw:unknown):CompletenessProtocol|null{
 if(!obj(raw)||raw.schema!==1)return null;if(raw.manifest===null)return emptyProtocol();
 const m=raw.manifest;if(!obj(m)||!sourceOk(m.source)||!keyOk(m.documentKey)||!timestamp(m.confirmedAt)||!Array.isArray(m.entries)||!m.entries.length||m.entries.length>MAX_FILES)return null;
 const entries:ManifestEntry[]=[];let total=0;
 for(const e of m.entries){
  if(!obj(e)||!validPath(e.path))return null;const path=e.path;
  if(entries.some(p=>p.path.toLocaleLowerCase("pl-PL")===path.toLocaleLowerCase("pl-PL")))return null;
  const f=e.file;
  if(f===null){entries.push({path:e.path,file:null});continue;}
  if(!obj(f)||!hash(f.sha256))return null;
  if(f.kind==="pdf"&&isPdf(e.path)&&int(f.total,1,200)&&Array.isArray(f.reads)&&f.reads.every(r=>obj(r)&&int(r.page,1,f.total as number)&&["ready","partial","empty","unavailable"].includes(String(r.native))&&timestamp(r.at))&&new Set(f.reads.map(r=>r.page)).size===f.reads.length&&Array.isArray(f.pages)&&f.pages.every(p=>validPage(p,f.total as number))&&new Set(f.pages.map(p=>p.page)).size===f.pages.length&&f.pages.every(p=>Array.isArray(f.reads)&&f.reads.some(r=>r.page===p.page))){
   total+=f.total;if(total>MAX_PAGES)return null;entries.push({path:e.path,file:{kind:"pdf",sha256:f.sha256,total:f.total,reads:f.reads,pages:f.pages}});continue;
  }
  if(f.kind==="other"&&!isPdf(e.path)&&reviewOutcomes.includes(f.outcome as ReviewOutcome)&&str(f.note,5,400)&&timestamp(f.at)){entries.push({path:e.path,file:{kind:"other",sha256:f.sha256,outcome:f.outcome as ReviewOutcome,note:f.note,at:f.at}});continue;}
  return null;
 }
 return {schema:1,manifest:{source:m.source,documentKey:m.documentKey,confirmedAt:m.confirmedAt,entries}};
}
export function currentManifest(p:CompletenessProtocol,key:string){return !!p.manifest&&keyOk(key)&&p.manifest.documentKey===key;}
function changeFile(p:CompletenessProtocol,key:string,path:string,file:PdfFile|OtherFile,replace:boolean):CompletenessProtocol{
 if(!currentManifest(p,key))throw Error("Zmieniono dokumentację. Potwierdź nowy spis.");
 const m=p.manifest!,e=m.entries.find(e=>e.path===path);if(!e)throw Error("Brak załącznika w spisie.");
 if(e.file&&(e.file.sha256!==file.sha256||e.file.kind!==file.kind||e.file.kind==="pdf"&&file.kind==="pdf"&&e.file.total!==file.total)&&!replace)throw Error("Inny oryginał. Zmiana pliku wymaga wyzerowania jego wcześniejszej weryfikacji.");
 const next=readProtocol({schema:1,manifest:{...m,entries:m.entries.map(e=>e.path===path?{...e,file}:e)}});if(!next)throw Error("Nieprawidłowy zapis lub przekroczono limit 2000 stron.");
 return next;
}
export function registerPdf(p:CompletenessProtocol,key:string,path:string,pdf:Pick<LocalPdfPage,"name"|"sha256"|"page"|"total"|"drawingLabels">,replace=false,now=new Date().toISOString()){
 if(!isPdf(path)||pdf.name.normalize("NFC")!==path.split("/").at(-1)||!hash(pdf.sha256)||!int(pdf.total,1,200)||!int(pdf.page,1,pdf.total))throw Error("Oryginał nie odpowiada plikowi ze spisu.");
 const prior=p.manifest?.entries.find(e=>e.path===path)?.file;
 const same=prior?.kind==="pdf"&&prior.sha256===pdf.sha256&&prior.total===pdf.total;
 const reads=same?prior.reads:[];
 return changeFile(p,key,path,{kind:"pdf",sha256:pdf.sha256,total:pdf.total,reads:[...reads.filter(r=>r.page!==pdf.page),{page:pdf.page,native:pdf.drawingLabels?.status??"unavailable",at:now}].sort((a,b)=>a.page-b.page),pages:same?prior.pages:[]},replace);
}
export function reviewPage(p:CompletenessProtocol,key:string,path:string,pdf:LocalPdfPage,kind:ReviewKind,outcome:ReviewOutcome,note:string,attested:boolean,now=new Date().toISOString()){
 const f=p.manifest?.entries.find(e=>e.path===path)?.file;
 if(!attested||f?.kind!=="pdf"||f.sha256!==pdf.sha256||f.total!==pdf.total||pdf.name.normalize("NFC")!==path.split("/").at(-1))throw Error("Najpierw otwórz i zweryfikuj dokładny oryginał strony.");
 const record:PageReview={page:pdf.page,kind,outcome,native:pdf.drawingLabels?.status??"unavailable",note:note.trim(),at:now};
 if(!validPage(record,f.total))throw Error("Wybierz wynik, podaj przyczynę braku odczytu i potwierdź.");
 return changeFile(p,key,path,{...f,pages:[...f.pages.filter(r=>r.page!==pdf.page),record].sort((a,b)=>a.page-b.page)},false);
}
export function reviewOther(p:CompletenessProtocol,key:string,path:string,name:string,sha256:string,outcome:ReviewOutcome,note:string,attested:boolean,replace=false,now=new Date().toISOString()){
 if(!attested||isPdf(path)||name.normalize("NFC")!==path.split("/").at(-1)||!hash(sha256)||!str(note.trim(),5,400))throw Error("Potwierdź lokalny plik i opisz sposób lub przeszkodę w weryfikacji.");
 return changeFile(p,key,path,{kind:"other",sha256,outcome,note:note.trim(),at:now},replace);
}
/** Extraction indicators only. A matching OCR excerpt cannot certify the original page. */
export function pageExtraction(file:PdfFile,batches:readonly DrawingBatch[],documents:readonly InventoryDocument[],page:number){
 const batch=batches.find(b=>b.sha256===file.sha256&&b.total===file.total)?.pages.find(x=>x.page===page);
 const native=batch?.status??file.reads.find(x=>x.page===page)?.native??null;
 const candidates=documentInventory(documents).packages.flatMap(p=>p.latest&&p.items.every(d=>Number.isSafeInteger(Number(d.version))&&Number(d.version)>=1)&&new Set(p.items.map(d=>Number(d.version))).size===p.items.length?[p.latest]:[]);
 const prefix=`[Wyciąg OCR: strona ${page}/${file.total} (z PDF); SHA-256 PDF: ${file.sha256}; PDFium i Tesseract lokalnie (pol+eng); pewność nieustalona; `;
 const suffix="weryfikacja użytkownika dotyczy tylko tej strony; nie pełna dokumentacja]";
 const hits=candidates.flatMap(d=>{
  if(!d.title.endsWith(` — OCR lokalny s. ${page}/${file.total} · SHA-256 ${file.sha256}`))return [];
  const s=d.content_excerpt??"";
  return s.startsWith(prefix+suffix+"\n")&&s.slice((prefix+suffix+"\n").length).trim()?["saved"]:s.startsWith(prefix+"wynik skrócony; "+suffix+"\n")&&s.slice((prefix+"wynik skrócony; "+suffix+"\n").length).trim()?["truncated"]:[];
 });
 return {native,ocr:hits.length===1?hits[0]:hits.length>1?"ambiguous":null};
}
export function protocolSummary(p:CompletenessProtocol,key:string){
 const current=currentManifest(p,key),entries=p.manifest?.entries??[];
 let total=0,reviewed=0,unreadable=0,skipped=0,missing=0,otherReviewed=0,otherBlocked=0,rendered=0,nativeReady=0;
 const gaps:string[]=[];
 for(const e of entries){
  if(!e.file){missing++;gaps.push(e.path+" — brak oryginału");continue;}
  const f=e.file;if(f.kind==="other"){if(f.outcome==="reviewed")otherReviewed++;else{otherBlocked++;gaps.push(e.path+" — "+(f.outcome==="unreadable"?"nieczytelny":"pominięty"));}continue;}
  total+=f.total;rendered+=f.reads.length;nativeReady+=f.reads.filter(r=>r.native==="ready").length;
  for(let page=1;page<=f.total;page++){
   const r=f.pages.find(x=>x.page===page);if(r?.outcome==="reviewed"){reviewed++;continue;}
   if(r?.outcome==="unreadable")unreadable++;else if(r?.outcome==="skipped")skipped++;
   gaps.push(`${e.path} · s. ${page} — ${r?r.kind+" / "+(r.outcome==="unreadable"?"nieczytelna":"pominięta"):"bez weryfikacji"}`);
  }
 }
 return {current,complete:current&&entries.length>0&&!gaps.length,total,rendered,nativeReady,reviewed,unreadable,skipped,missing,otherReviewed,otherBlocked,pending:total-reviewed-unreadable-skipped,gaps};
}
export type ProtocolRecord={id:string;rev:number;salt:ArrayBuffer;iv:ArrayBuffer;cipher:ArrayBuffer};
const validRecord=(r:ProtocolRecord,s:string)=>!!r&&scopeOk(s)&&r.id===s&&int(r.rev,1,Number.MAX_SAFE_INTEGER)&&r.salt instanceof ArrayBuffer&&r.salt.byteLength===16&&r.iv instanceof ArrayBuffer&&r.iv.byteLength===12&&r.cipher instanceof ArrayBuffer&&r.cipher.byteLength>16&&r.cipher.byteLength<=MAX_BYTES+16;
const aad=(r:Pick<ProtocolRecord,"id"|"rev">)=>new TextEncoder().encode(JSON.stringify(["tender-analysis-completeness-v1",r.id,r.rev]));
export const protocolKey=deriveQueueKey;
export async function sealProtocol(scope:string,p:CompletenessProtocol,rev:number,salt:ArrayBuffer,key:CryptoKey):Promise<ProtocolRecord>{
 if(!scopeOk(scope)||!readProtocol(p)||!int(rev,1,Number.MAX_SAFE_INTEGER)||salt.byteLength!==16)throw Error("Nieprawidłowy protokół.");
 const bytes=new TextEncoder().encode(JSON.stringify(p));if(bytes.byteLength>MAX_BYTES)throw Error("Limit 1 MiB protokołu.");
 const meta={id:scope,rev,salt,iv:crypto.getRandomValues(new Uint8Array(12)).buffer};
 return {...meta,cipher:await crypto.subtle.encrypt({name:"AES-GCM",iv:meta.iv,additionalData:aad(meta)},key,bytes)};
}
export async function unsealProtocol(r:ProtocolRecord,scope:string,key:CryptoKey){
 if(!validRecord(r,scope))throw Error("Nieprawidłowy zapis protokołu.");
 try{const b=await crypto.subtle.decrypt({name:"AES-GCM",iv:r.iv,additionalData:aad(r)},key,r.cipher),p=readProtocol(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(b)));if(!p)throw Error("invalid");return p;}catch{throw Error("Nieprawidłowe hasło lub zmieniony zapis.");}
}
function dbOpen(){return new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open("octopus-tender-analysis-completeness-v1",1);r.onupgradeneeded=()=>r.result.createObjectStore("protocols",{keyPath:"id"});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error("Nie udało się otworzyć protokołu."));r.onblocked=()=>reject(Error("Zamknij starszą kartę aplikacji."));});}
function request<T>(r:IDBRequest<T>){return new Promise<T>((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
function completed(t:IDBTransaction){return new Promise<void>((res,rej)=>{t.oncomplete=()=>res();t.onerror=t.onabort=()=>rej(t.error??Error("Nie udało się zapisać protokołu."));});}
export async function loadProtocol(scope:string){if(!scopeOk(scope))throw Error("Nieprawidłowy zakres.");const db=await dbOpen();try{const r=await request<ProtocolRecord|undefined>(db.transaction("protocols").objectStore("protocols").get(scope));if(r&&!validRecord(r,scope))throw Error("Uszkodzony protokół.");return r??null;}finally{db.close();}}
export async function saveProtocol(r:ProtocolRecord,expected:number){if(!validRecord(r,r.id)||r.rev!==expected+1)throw Error("Niezgodna wersja.");const db=await dbOpen();try{const tx=db.transaction("protocols","readwrite"),done=completed(tx),s=tx.objectStore("protocols"),get=s.get(r.id);let error="";
 get.onsuccess=()=>{if((get.result?.rev??0)!==expected){error="Protokół zmieniono w innej karcie. Odblokuj ponownie.";return;}if(!get.result){const cnt=s.count();cnt.onsuccess=()=>{if(cnt.result>=20){error="Limit 20 protokołów lokalnych.";return;}s.add(r);};}else s.put(r);};await done;if(error)throw Error(error);
 }finally{db.close();}}
