import {readProjectLinkSource,readLinkRow,sameLinkRow,projectLinkUuid,excerptLinkSource,type ExcerptLinkSource,type LinkRow} from "./reviewed-project-links";
import type {LocalDocumentPassage} from "./local-document-semantic";
import type {DrawingEstimateIndex} from "./drawing-estimate-links";
import type {LocalPdfPage} from "./local-pdf-preview";
import {deriveQueueKey} from "./ocr-queue";
import type {PdfGeometry} from "./pdf-page-compare";
import type {Point} from "./pdf-takeoff";

const HASH=/^[a-f0-9]{64}$/,MAX_BYTES=2*1024*1024,CASE_LIMIT=20;
export const ANNOTATION_LIMIT=100,ANNOTATION_VERSION_LIMIT=300;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const text=(x:unknown,min:number,max:number):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(x);
const int=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const scopeOk=(s:string)=>s.split("/").length===3&&s.split("/").every(projectLinkUuid);
const keyOk=(s:unknown):s is string=>typeof s==="string"&&s.length<=16000&&!s.startsWith("unknown:")&&s.startsWith("[")&&s.endsWith("]");
export type Region={x:number;y:number;w:number;h:number};
export type PdfRegionSource={kind:"pdf_region";sha256:string;name:string;page:number;total:number;geometry:PdfGeometry;region:Region};
export type AnnotationSource=PdfRegionSource|ExcerptLinkSource;
export type QuestionSnapshot={id:string;version:number;title?:string|null;body:string};
export type AnnotationTarget={kind:"row";revision:number;row:LinkRow}|{kind:"question";question:QuestionSnapshot}|null;
export type AnnotationVersion={version:number;comment:string;target:AnnotationTarget;createdAt:string};
export type PageAnnotation={id:string;documentKey:string;source:AnnotationSource;versions:AnnotationVersion[]};
export type AnnotationBook={schema:1;annotations:PageAnnotation[]};
export function regionFromPoints(a:Point,b:Point,g:PdfGeometry):Region|null{
 if(![a.x,b.x,a.y,b.y].every(Number.isFinite)||Math.min(a.x,b.x)<0||Math.min(a.y,b.y)<0||Math.max(a.x,b.x)>g.width||Math.max(a.y,b.y)>g.height)return null;
 const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.abs(a.x-b.x),h=Math.abs(a.y-b.y);
 return w>=3&&h>=3?{x,y,w,h}:null;
}
export function readAnnotationSource(raw:unknown):AnnotationSource|null{
 if(!object(raw))return null;
 if(raw.kind==="stored_excerpt"){const s=readProjectLinkSource(raw);return s?.kind==="stored_excerpt"&&s.version!==null?s:null;}
 if(raw.kind!=="pdf_region"||!exact(raw,["kind","sha256","name","page","total","geometry","region"])||typeof raw.sha256!=="string"||!HASH.test(raw.sha256)||!text(raw.name,1,250)||!int(raw.total,1,200)||!int(raw.page,1,raw.total)||!object(raw.geometry)||!object(raw.region))return null;
 const g=raw.geometry,r=raw.region;
 if(!exact(g,["width","height","originalWidth","originalHeight"])||!int(g.width,1,4096)||!int(g.height,1,4096)||g.width*g.height>4_000_000||!number(g.originalWidth,1,20000)||!number(g.originalHeight,1,20000)||Math.abs(g.width*g.originalHeight-g.height*g.originalWidth)>g.originalWidth+g.originalHeight)return null;
 if(!exact(r,["x","y","w","h"])||!number(r.x,0,g.width)||!number(r.y,0,g.height)||!number(r.w,3,g.width)||!number(r.h,3,g.height)||r.x+r.w>g.width+1e-8||r.y+r.h>g.height+1e-8)return null;
 return {kind:"pdf_region",sha256:raw.sha256,name:raw.name,page:raw.page,total:raw.total,geometry:{width:g.width,height:g.height,originalWidth:g.originalWidth,originalHeight:g.originalHeight},region:{x:r.x,y:r.y,w:r.w,h:r.h}};
}
export function pdfRegionSource(p:LocalPdfPage,r:Region):PdfRegionSource|null{
 const s=readAnnotationSource({kind:"pdf_region",sha256:p.sha256,name:p.name,page:p.page,total:p.total,geometry:p.geometry,region:r});
 return s?.kind==="pdf_region"?s:null;
}
export function samePdfRegionPage(s:PdfRegionSource,p:LocalPdfPage|null){
 return !!p&&p.sha256===s.sha256&&p.page===s.page&&p.total===s.total&&(["width","height","originalWidth","originalHeight"] as const).every(k=>p.geometry[k]===s.geometry[k]);
}
export function sourceCurrent(a:Pick<PageAnnotation,"source"|"documentKey">,documentKey:string,passages:readonly LocalDocumentPassage[],page:LocalPdfPage|null):"current"|"stale"|"unopened"{
 if(!keyOk(documentKey)||a.documentKey!==documentKey)return "stale";
 if(a.source.kind==="pdf_region")return samePdfRegionPage(a.source,page)?"current":"unopened";
 return passages.some(p=>JSON.stringify(excerptLinkSource(p))===JSON.stringify(a.source))?"current":"stale";
}
export function questionSnapshot(q:QuestionSnapshot):QuestionSnapshot|null{
 if(!projectLinkUuid(q.id)||!int(q.version,1,1e9)||!text(q.body,1,10000)||!(q.title==null||text(q.title,0,220)))return null;
 return {id:q.id,version:q.version,title:q.title??null,body:q.body};
}
function readTarget(raw:unknown):AnnotationTarget|undefined{
 if(raw===null)return null;
 if(!object(raw))return undefined;
 if(raw.kind==="row"&&exact(raw,["kind","revision","row"])&&int(raw.revision,1,1e9)){const row=readLinkRow(raw.row);if(row)return {kind:"row",revision:raw.revision,row};}
 if(raw.kind==="question"&&exact(raw,["kind","question"])&&object(raw.question)&&exact(raw.question,["id","version","title","body"])){const q=questionSnapshot(raw.question as QuestionSnapshot);if(q)return {kind:"question",question:q};}
 return undefined;
}
export function targetCurrent(t:AnnotationTarget,index:DrawingEstimateIndex|null,revision:number,questions:readonly QuestionSnapshot[]){
 if(t===null)return true;
 if(t.kind==="row")return !!index?.valid&&index.revision===revision&&t.revision===revision&&index.rows.some(r=>r.id===t.row.id&&sameLinkRow(t.row,r));
 return questions.some(q=>{const s=questionSnapshot(q);return !!s&&JSON.stringify(s)===JSON.stringify(t.question);});
}
export function readAnnotationBook(raw:unknown):AnnotationBook|null{
 if(!object(raw)||!exact(raw,["schema","annotations"])||raw.schema!==1||!Array.isArray(raw.annotations)||raw.annotations.length>ANNOTATION_LIMIT)return null;
 const ids=new Set<string>(),annotations:PageAnnotation[]=[];let total=0;
 for(const a of raw.annotations){
  if(!object(a)||!exact(a,["id","source","documentKey","versions"])||!projectLinkUuid(a.id)||ids.has(a.id)||!keyOk(a.documentKey)||!Array.isArray(a.versions)||!a.versions.length)return null;
  const source=readAnnotationSource(a.source);if(!source)return null;ids.add(a.id);const versions:AnnotationVersion[]=[];
  for(const [i,v] of a.versions.entries()){
   if(!object(v)||!exact(v,["version","comment","target","createdAt"])||v.version!==i+1||!text(v.comment,1,1000)||!text(v.createdAt,1,80)||!Number.isFinite(Date.parse(v.createdAt)))return null;
   const target=readTarget(v.target);if(target===undefined)return null;versions.push({version:i+1,comment:v.comment,target,createdAt:v.createdAt});
   if(++total>ANNOTATION_VERSION_LIMIT)return null;
  }
  annotations.push({id:a.id,source,documentKey:a.documentKey,versions});
 }
 return {schema:1,annotations};
}
export function appendAnnotation(book:AnnotationBook,source:AnnotationSource,documentKey:string,comment:string,target:AnnotationTarget,editId:string|null,now=new Date().toISOString(),id=crypto.randomUUID()):AnnotationBook{
 if(!readAnnotationBook(book)||!keyOk(documentKey)||!readAnnotationSource(source)||!text(comment.trim(),1,1000)||readTarget(target)===undefined)throw Error("Nieprawidłowa adnotacja.");
 const existing=editId?book.annotations.find(a=>a.id===editId):null;
 if(editId&&(!existing||existing.documentKey!==documentKey||JSON.stringify(existing.source)!==JSON.stringify(source)))throw Error("Nie zmieniamy odwołania istniejącej adnotacji.");
 const version={version:(existing?.versions.length??0)+1,comment:comment.trim(),target,createdAt:now};
 const next:AnnotationBook={schema:1,annotations:existing?book.annotations.map(a=>a.id===editId?{...a,versions:[...a.versions,version]}:a):[...book.annotations,{id,source,documentKey,versions:[version]}]};
 const checked=readAnnotationBook(next);if(!checked)throw Error("Limit 100 adnotacji lub 300 wersji w sprawie.");return checked;
}
export type AnnotationRecord={id:string;rev:number;salt:ArrayBuffer;iv:ArrayBuffer;cipher:ArrayBuffer};
const validRecord=(r:AnnotationRecord,scope:string)=>!!r&&scopeOk(scope)&&r.id===scope&&int(r.rev,1,Number.MAX_SAFE_INTEGER)&&r.salt instanceof ArrayBuffer&&r.salt.byteLength===16&&r.iv instanceof ArrayBuffer&&r.iv.byteLength===12&&r.cipher instanceof ArrayBuffer&&r.cipher.byteLength>16&&r.cipher.byteLength<=MAX_BYTES+16;
const aad=(r:Pick<AnnotationRecord,"id"|"rev">)=>new TextEncoder().encode(JSON.stringify(["tender-annotations-v1",r.id,r.rev]));
export const annotationKey=deriveQueueKey;
export async function sealAnnotationBook(scope:string,book:AnnotationBook,rev:number,salt:ArrayBuffer,key:CryptoKey):Promise<AnnotationRecord>{
 if(!scopeOk(scope)||!readAnnotationBook(book)||!int(rev,1,Number.MAX_SAFE_INTEGER)||salt.byteLength!==16)throw Error("Nieprawidłowy zapis adnotacji.");
 const bytes=new TextEncoder().encode(JSON.stringify(book));if(bytes.byteLength>MAX_BYTES)throw Error("Limit 2 MiB zaszyfrowanej książki.");
 const meta={id:scope,rev,salt,iv:crypto.getRandomValues(new Uint8Array(12)).buffer};
 return {...meta,cipher:await crypto.subtle.encrypt({name:"AES-GCM",iv:meta.iv,additionalData:aad(meta)},key,bytes)};
}
export async function unsealAnnotationBook(r:AnnotationRecord,scope:string,key:CryptoKey):Promise<AnnotationBook>{
 if(!validRecord(r,scope))throw Error("Nieprawidłowy zapis lokalny.");
 try{const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv:r.iv,additionalData:aad(r)},key,r.cipher),book=readAnnotationBook(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));if(!book)throw Error("invalid");return book;}catch{throw Error("Nieprawidłowe hasło lub zmieniony zapis.");}
}
function openDb(){return new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open("octopus-tender-annotations-v1",1);req.onupgradeneeded=()=>req.result.createObjectStore("books",{keyPath:"id"});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error("Nie udało się otworzyć adnotacji."));req.onblocked=()=>reject(Error("Zamknij starszą kartę aplikacji."));});}
function request<T>(req:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function completed(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??Error("Nie udało się zapisać adnotacji."));});}
export async function readAnnotationRecord(scope:string){if(!scopeOk(scope))throw Error("Nieprawidłowy zakres.");const db=await openDb();try{const r=await request<AnnotationRecord|undefined>(db.transaction("books").objectStore("books").get(scope));if(r&&!validRecord(r,scope))throw Error("Uszkodzony zapis adnotacji.");return r??null;}finally{db.close();}}
export async function storeAnnotationRecord(r:AnnotationRecord,expected:number){if(!validRecord(r,r.id)||r.rev!==expected+1)throw Error("Nieprawidłowa wersja adnotacji.");const db=await openDb();try{
 const tx=db.transaction("books","readwrite"),done=completed(tx),books=tx.objectStore("books"),get=books.get(r.id);let reason="";
 get.onsuccess=()=>{const old=get.result as AnnotationRecord|undefined;if((old?.rev??0)!==expected){reason="Adnotacje zmienione w innej karcie. Zamknij i odblokuj ponownie.";return;}if(!old){const count=books.count();count.onsuccess=()=>{if(count.result>=CASE_LIMIT){reason="Limit 20 lokalnych książek adnotacji.";return;}books.add(r);};}else books.put(r);};
 await done;if(reason)throw Error(reason);
 }finally{db.close();}}
