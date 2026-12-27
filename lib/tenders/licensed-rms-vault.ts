import {deriveQueueKey} from "./ocr-queue";
import {readRmsBook,type RmsBook} from "./licensed-rms";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_BYTES=6*1024*1024,MAX_BOOKS=8,MAX_VAULT_BYTES=24*1024*1024;
export type RmsRecord={id:string;rev:number;salt:ArrayBuffer;iv:ArrayBuffer;cipher:ArrayBuffer};
export function rmsScope(userId:string,workspaceId:string){if(!UUID.test(userId)||!UUID.test(workspaceId))throw Error("Brak prawidłowego zakresu użytkownika i firmy.");return userId.toLowerCase()+"/"+workspaceId.toLowerCase();}
const scopeOk=(s:string)=>s.split("/").length===2&&s.split("/").every(x=>UUID.test(x));
const validRecord=(r:RmsRecord,s:string)=>scopeOk(s)&&r?.id===s&&Number.isSafeInteger(r.rev)&&r.rev>=1&&r.salt instanceof ArrayBuffer&&r.salt.byteLength===16&&r.iv instanceof ArrayBuffer&&r.iv.byteLength===12&&r.cipher instanceof ArrayBuffer&&r.cipher.byteLength>16&&r.cipher.byteLength<=MAX_BYTES+16;
const aad=(r:Pick<RmsRecord,"id"|"rev">)=>new TextEncoder().encode(JSON.stringify(["tender-licensed-rms-v1",r.id,r.rev]));
export const rmsKey=deriveQueueKey;
export async function sealRmsBook(scope:string,book:RmsBook,rev:number,salt:ArrayBuffer,key:CryptoKey):Promise<RmsRecord>{
 if(!scopeOk(scope)||!readRmsBook(book)||!Number.isSafeInteger(rev)||rev<1||salt.byteLength!==16)throw Error("Nieprawidłowy rejestr RMS.");
 const bytes=new TextEncoder().encode(JSON.stringify(book));if(bytes.length>MAX_BYTES)throw Error("Limit 6 MiB rejestru.");
 const meta={id:scope,rev,salt,iv:crypto.getRandomValues(new Uint8Array(12)).buffer};
 return {...meta,cipher:await crypto.subtle.encrypt({name:"AES-GCM",iv:meta.iv,additionalData:aad(meta)},key,bytes)};
}
export async function unsealRmsBook(r:RmsRecord,scope:string,key:CryptoKey):Promise<RmsBook>{
 if(!validRecord(r,scope))throw Error("Nieprawidłowy zapis lokalny.");
 try{const b=await crypto.subtle.decrypt({name:"AES-GCM",iv:r.iv,additionalData:aad(r)},key,r.cipher),book=readRmsBook(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(b)));if(!book)throw Error("invalid");return book;}catch{throw Error("Niewłaściwe hasło lub zmieniony rejestr RMS.");}
}
function openDb(){return new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open("octopus-tender-licensed-rms-v1",1);req.onupgradeneeded=()=>req.result.createObjectStore("books",{keyPath:"id"});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error("Nie udało się otworzyć rejestru RMS."));req.onblocked=()=>reject(Error("Zamknij starszą kartę aplikacji."));});}
function request<T>(req:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function completed(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??Error("Nie udało się zapisać rejestru RMS."));});}
export async function loadRmsRecord(scope:string){if(!scopeOk(scope))throw Error("Nieprawidłowy zakres.");const db=await openDb();try{const r=await request<RmsRecord|undefined>(db.transaction("books").objectStore("books").get(scope));if(r&&!validRecord(r,scope))throw Error("Uszkodzony rejestr RMS.");return r??null;}finally{db.close();}}
export async function storeRmsRecord(record:RmsRecord,expected:number){
 if(!validRecord(record,record.id)||record.rev!==expected+1)throw Error("Nieprawidłowa wersja rejestru.");
 const db=await openDb();try{const tx=db.transaction("books","readwrite"),done=completed(tx),store=tx.objectStore("books"),get=store.getAll();let reason="";
  get.onsuccess=()=>{const rows=get.result as RmsRecord[],old=rows.find(x=>x.id===record.id);if((old?.rev??0)!==expected){reason="Rejestr zmienił się w innej karcie. Zablokuj i odblokuj ponownie.";return;}if(rows.length+(old?0:1)>MAX_BOOKS||rows.reduce((sum,x)=>sum+(x.id===record.id?0:x.cipher.byteLength),record.cipher.byteLength)>MAX_VAULT_BYTES){reason="Limit 8 lokalnych rejestrów lub 24 MiB.";return;}store.put(record);};
  await done;if(reason)throw Error(reason);
 }finally{db.close();}
}
