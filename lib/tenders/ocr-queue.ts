import {LOCAL_OCR_PDF_MAX_BYTES,LOCAL_OCR_PDF_MAX_PAGES} from "./local-ocr";
export const OCR_QUEUE_BATCH=3,OCR_QUEUE_TEXT_LIMIT=12_000,OCR_QUEUE_JOB_LIMIT=12,OCR_QUEUE_BYTES=8*1024*1024;
const HASH=/^[a-f0-9]{64}$/,SCOPE=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}){2}$/;
const states=["pending","reading","failed","ready","saving","save_unknown","accepted"] as const;
export type OcrQueueState=typeof states[number];
export type OcrQueuePage={page:number,state:OcrQueueState,attempts:number,text:string,truncated:boolean,error:string|null};
export type OcrQueue={version:1,sha256:string,size:number,name:string,pageCount:number,rows:OcrQueuePage[]};
const plain=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const int=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=min&&v<=max;
const safeName=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=200&&!/[\x00-\x1f\x7f\\/]/.test(v);
export function createOcrQueue(sha256:string,size:number,name:string,pageCount:number):OcrQueue{
 const q={version:1 as const,sha256,size,name,pageCount,rows:Array.from({length:int(pageCount,1,LOCAL_OCR_PDF_MAX_PAGES)?pageCount:0},(_,i)=>({page:i+1,state:"pending" as const,attempts:0,text:"",truncated:false,error:null}))};
 if(!validateOcrQueue(q,sha256,size))throw Error("Nieprawidłowa tożsamość PDF.");return q;
}
export function validateOcrQueue(raw:unknown,hash:string,size:number):raw is OcrQueue{
 const q=plain(raw);if(!q||q.version!==1||!HASH.test(hash)||q.sha256!==hash||q.size!==size||!int(size,8,LOCAL_OCR_PDF_MAX_BYTES)||!safeName(q.name)||!int(q.pageCount,1,LOCAL_OCR_PDF_MAX_PAGES)||!Array.isArray(q.rows)||q.rows.length!==q.pageCount)return false;
 return q.rows.every((raw,i)=>{const r=plain(raw);if(!r||r.page!==i+1||!states.includes(r.state as OcrQueueState)||!int(r.attempts,0,100)||typeof r.text!=="string"||r.text.length>OCR_QUEUE_TEXT_LIMIT||typeof r.truncated!=="boolean"||r.error!==null&&(typeof r.error!=="string"||r.error.length>180))return false;
  const hasText=["ready","saving","save_unknown","accepted"].includes(String(r.state));
  return hasText?Boolean(r.text.trim()&&r.attempts>0)&&(r.state==="save_unknown"?typeof r.error==="string":r.error===null):r.text===""&&r.truncated===false&&(r.state==="pending"?r.attempts===0&&r.error===null:r.attempts>0&&(r.state==="failed"?typeof r.error==="string":r.error===null));
 });
}
export function queueResume(q:OcrQueue):OcrQueue{
 return {...q,rows:q.rows.map(r=>r.state==="reading"?{...r,state:"failed",error:"Odczyt przerwany przed zapisaniem wyniku."}:r.state==="saving"?{...r,state:"save_unknown",error:"Nie potwierdzono zapisu. Sprawdź dokumentację lub ponów ten sam zapis."}:r)};
}
export function nextOcrPages(q:OcrQueue,mode:"pending"|"failed"):number[]{return q.rows.filter(r=>r.state===mode&&r.attempts<100).slice(0,OCR_QUEUE_BATCH).map(r=>r.page);}
export function queueBegin(q:OcrQueue,page:number):OcrQueue{
 const r=q.rows[page-1];if(!r||!["pending","failed"].includes(r.state)||r.attempts>=100)throw Error("Strona nie jest gotowa do odczytu.");
 return patch(q,page,{...r,state:"reading",attempts:r.attempts+1,error:null});
}
function patch(q:OcrQueue,page:number,row:OcrQueuePage):OcrQueue{return {...q,rows:q.rows.map(r=>r.page===page?row:r)};}
export function queueFinish(q:OcrQueue,page:number,result:{text:string,truncated:boolean,pageCount:number}|null,error?:string):OcrQueue{
 const r=q.rows[page-1];if(!r||r.state!=="reading")throw Error("Nie rozpoczęto strony.");
 if(!result||result.pageCount!==q.pageCount||!result.text.trim())return patch(q,page,{...r,state:"failed",error:(error||(!result?"Nie udało się odczytać strony.":result.pageCount!==q.pageCount?"Niezgodna liczba stron PDF.":"Nie rozpoznano tekstu.")).slice(0,180)});
 return patch(q,page,{...r,state:"ready",text:result.text.slice(0,OCR_QUEUE_TEXT_LIMIT),truncated:result.truncated||result.text.length>OCR_QUEUE_TEXT_LIMIT,error:null});
}
export function queueBeginSave(q:OcrQueue,page:number):OcrQueue{
 const r=q.rows[page-1];if(!r||!["ready","save_unknown"].includes(r.state))throw Error("Strona nie jest gotowa do akceptacji.");
 return patch(q,page,{...r,state:"saving",error:null});
}
export function queueFinishSave(q:OcrQueue,page:number,confirmed:boolean):OcrQueue{
 const r=q.rows[page-1];if(!r||r.state!=="saving")throw Error("Nie rozpoczęto zapisu.");
 return patch(q,page,confirmed?{...r,state:"accepted",error:null}:{...r,state:"save_unknown",error:"Nie potwierdzono zapisu. Ponów ten sam wyciąg po sprawdzeniu dokumentacji."});
}
export function queueDocument(q:OcrQueue,page:number){
 const r=q.rows[page-1];if(!r||!["ready","save_unknown","saving"].includes(r.state)||!r.text.trim())throw Error("Brak tekstu do akceptacji.");
 return {title:`${q.name.slice(0,115)} — OCR lokalny s. ${page}/${q.pageCount} · SHA-256 ${q.sha256}`,source_url:null,content_excerpt:`[Wyciąg OCR: strona ${page}/${q.pageCount} (z PDF); SHA-256 PDF: ${q.sha256}; PDFium i Tesseract lokalnie (pol+eng); pewność nieustalona; ${r.truncated?"wynik skrócony; ":""}weryfikacja użytkownika dotyczy tylko tej strony; nie pełna dokumentacja]\n${r.text}`};
}
export type QueueRecord={id:string,scope:string,sha256:string,rev:number,salt:ArrayBuffer,iv:ArrayBuffer,cipher:ArrayBuffer};
export const queueId=(scope:string,hash:string)=>{if(!SCOPE.test(scope)||!HASH.test(hash))throw Error("Nieprawidłowy zakres kolejki.");return scope+"/"+hash;};
const aad=(r:Pick<QueueRecord,"id"|"scope"|"sha256"|"rev">)=>new TextEncoder().encode(JSON.stringify(["tender-ocr-queue-v1",r.id,r.scope,r.sha256,r.rev]));
export async function deriveQueueKey(pass:string,salt:ArrayBuffer){
 if(pass.length<12||pass.length>200||salt.byteLength!==16)throw Error("Hasło kolejki musi mieć 12–200 znaków.");
 const raw=await crypto.subtle.importKey("raw",new TextEncoder().encode(pass),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations:310_000},raw,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export function validQueueRecord(r:QueueRecord,scope:string,hash:string){return Boolean(r&&r.id===queueId(scope,hash)&&r.scope===scope&&r.sha256===hash&&int(r.rev,1,Number.MAX_SAFE_INTEGER)&&r.salt instanceof ArrayBuffer&&r.salt.byteLength===16&&r.iv instanceof ArrayBuffer&&r.iv.byteLength===12&&r.cipher instanceof ArrayBuffer&&r.cipher.byteLength>16&&r.cipher.byteLength<=OCR_QUEUE_BYTES+16);}
export async function sealQueue(scope:string,q:OcrQueue,rev:number,salt:ArrayBuffer,key:CryptoKey):Promise<QueueRecord>{
 if(!validateOcrQueue(q,q.sha256,q.size)||!int(rev,1,Number.MAX_SAFE_INTEGER)||salt.byteLength!==16)throw Error("Nieprawidłowy stan kolejki.");
 const bytes=new TextEncoder().encode(JSON.stringify(q));if(bytes.byteLength>OCR_QUEUE_BYTES)throw Error("Limit zaszyfrowanej kolejki 8 MiB. Zapisz wyniki i zakończ tę kolejkę.");
 const meta={id:queueId(scope,q.sha256),scope,sha256:q.sha256,rev,salt,iv:crypto.getRandomValues(new Uint8Array(12)).buffer};
 return {...meta,cipher:await crypto.subtle.encrypt({name:"AES-GCM",iv:meta.iv,additionalData:aad(meta)},key,bytes)};
}
export async function unsealQueue(r:QueueRecord,scope:string,hash:string,size:number,key:CryptoKey):Promise<OcrQueue>{
 if(!validQueueRecord(r,scope,hash))throw Error("Niezgodny zapis lokalnej kolejki.");
 try{const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:r.iv,additionalData:aad(r)},key,r.cipher),q=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(raw));if(!validateOcrQueue(q,hash,size))throw Error("invalid");return q;}
 catch{throw Error("Nieprawidłowe hasło, inny plik lub zmieniona kolejka.");}
}
function openDb(){return new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open("octopus-tender-ocr-queue-v1",1);req.onupgradeneeded=()=>req.result.createObjectStore("jobs",{keyPath:"id"});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error("Nie udało się otworzyć kolejki lokalnej."));req.onblocked=()=>reject(Error("Zamknij starszą kartę aplikacji."));});}
function request<T>(req:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function completed(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??Error("Nie udało się zapisać kolejki."));});}
export async function readQueueRecord(scope:string,hash:string){const db=await openDb();try{const r=await request<QueueRecord|undefined>(db.transaction("jobs").objectStore("jobs").get(queueId(scope,hash)));if(r&&!validQueueRecord(r,scope,hash))throw Error("Uszkodzony zapis kolejki.");return r??null;}finally{db.close();}}
export async function storeQueueRecord(record:QueueRecord,expected:number){if(!validQueueRecord(record,record.scope,record.sha256)||record.rev!==expected+1)throw Error("Nieprawidłowa wersja kolejki.");const db=await openDb();try{
 const tx=db.transaction("jobs","readwrite"),done=completed(tx),jobs=tx.objectStore("jobs");let reason="";const get=jobs.get(record.id);
 get.onsuccess=()=>{const old=get.result as QueueRecord|undefined;if((old?.rev??0)!==expected){reason="Kolejka zmieniona w innej karcie. Otwórz ją ponownie.";return;}if(expected===0){const countReq=jobs.count();countReq.onsuccess=()=>{if(countReq.result>=OCR_QUEUE_JOB_LIMIT){reason="Limit 12 lokalnych kolejek. Zakończ i usuń niepotrzebną kolejkę.";return;}jobs.add(record);};}else jobs.put(record);};
 await done;if(reason)throw Error(reason);
 }finally{db.close();}}
export async function deleteQueueRecord(scope:string,hash:string,expected:number){const db=await openDb();try{const tx=db.transaction("jobs","readwrite"),done=completed(tx),jobs=tx.objectStore("jobs");let changed=false;const id=queueId(scope,hash),get=jobs.get(id);get.onsuccess=()=>{if(get.result?.rev!==expected){changed=true;return;}jobs.delete(id);};await done;if(changed)throw Error("Kolejka zmieniona w innej karcie. Otwórz ją ponownie.");}finally{db.close();}}
