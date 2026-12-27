import {calculateEstimates,type EstimateInput,type EstimateRow,type EstimateVariant} from "./estimates";

export const DRAFT_DB="octopus-tender-estimate-drafts-v1";
export const DRAFT_BYTES=2*1024*1024;
export type LocalEstimateDraft={estimate:EstimateInput;row:EstimateRow|null;scope:string;scopeSource:""|"boq"|"design";acceptCosts:boolean;tab:EstimateVariant};
export type DraftEnvelope={scope:string;token:string;revision:number;hash:string;updatedAt:number;iv:Uint8Array<ArrayBuffer>;cipher:ArrayBuffer};
export class DraftConflict extends Error {}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const variants=["boq","design","full"];
export function draftScope(workspace:string,user:string,tender:string){
  if([workspace,user,tender].some(x=>typeof x!=="string"||!x.trim()||x.length>200))throw new Error("Nieprawidłowy zakres szkicu.");
  return JSON.stringify([workspace,user,tender]);
}
export function canonicalDraft(value:unknown){
  return JSON.stringify(value,(_key,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v);
}
export async function estimateDraftHash(saved:EstimateInput){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonicalDraft(saved)));
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
}
const serious=new Set(["invalid_input","invalid_value","missing_value","duplicate_id"]);
export function validateEstimateDraft(value:unknown,revision:number):value is LocalEstimateDraft{
  if(!object(value)||!object(value.estimate)||!Array.isArray(value.estimate.rows)||value.estimate.rows.length>750||
    (value.estimate.revision??0)!==revision||typeof value.scope!=="string"||value.scope.length>200000||
    !["","boq","design"].includes(String(value.scopeSource))||typeof value.scopeSource!=="string"||
    typeof value.acceptCosts!=="boolean"||typeof value.tab!=="string"||!variants.includes(value.tab))return false;
  try{
    if(calculateEstimates(value.estimate).issues.some(i=>serious.has(i.code)))return false;
    if(value.row!==null){
      if(!object(value.row)||typeof value.row.label!=="string"||typeof value.row.unit!=="string")return false;
      const row={...value.row,label:value.row.label||"Robocza",unit:value.row.unit||"j.m."};
      if(calculateEstimates({...value.estimate,rows:[row],scope_checks:undefined,subcontractor_comparisons:undefined}).issues.some(i=>serious.has(i.code)))return false;
    }
    return true;
  }catch{return false;}
}
export function matchesDraft(record:Pick<DraftEnvelope,"hash"|"revision">,hash:string,revision:number){
  return record.hash===hash&&record.revision===revision;
}
function validEnvelope(value:unknown,scope:string):value is DraftEnvelope{
  return object(value)&&value.scope===scope&&typeof value.token==="string"&&/^[a-f0-9-]{36}$/i.test(value.token)&&
    typeof value.hash==="string"&&/^[a-f0-9]{64}$/.test(value.hash)&&Number.isSafeInteger(value.revision)&&Number(value.revision)>=0&&
    typeof value.updatedAt==="number"&&Number.isFinite(value.updatedAt)&&value.updatedAt>0&&
    value.iv instanceof Uint8Array&&value.iv.byteLength===12&&value.cipher instanceof ArrayBuffer&&value.cipher.byteLength>=16&&value.cipher.byteLength<=DRAFT_BYTES+16;
}
function open():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DRAFT_DB,1);
    req.onupgradeneeded=()=>{req.result.createObjectStore("drafts",{keyPath:"scope"});req.result.createObjectStore("keys");};
    req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error("Pamięć lokalna jest zablokowana."));req.onsuccess=()=>resolve(req.result);
  });
}
async function transact<T>(store:string,mode:IDBTransactionMode,run:(s:IDBObjectStore,done:(v:T)=>void,fail:(e:unknown)=>void)=>void):Promise<T>{
  const db=await open();
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(store,mode);let value:T;let failure:unknown;
    tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(failure??tx.error);tx.onabort=()=>reject(failure??tx.error);
    const fail=(e:unknown)=>{failure=e;try{tx.abort();}catch{reject(e);}};
    try{run(tx.objectStore(store),v=>{value=v;},fail);}catch(e){fail(e);}
  });}finally{db.close();}
}
export async function readDraft(scope:string):Promise<DraftEnvelope|null>{
  return transact("drafts","readonly",(s,done,fail)=>{const r=s.get(scope);r.onsuccess=()=>r.result===undefined?done(null):validEnvelope(r.result,scope)?done(r.result):fail(new Error("Uszkodzony zapis lokalny."));});
}
async function localKey(scope:string,create:boolean):Promise<CryptoKey>{
  const find=()=>transact<CryptoKey|undefined>("keys","readonly",(s,done)=>{const r=s.get(scope);r.onsuccess=()=>done(r.result);});
  const old=await find();if(old)return old;
  if(!create)throw new Error("Brak lokalnego klucza szkicu.");
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  return transact("keys","readwrite",(s,done)=>{const r=s.get(scope);r.onsuccess=()=>{if(r.result)done(r.result);else{s.add(key,scope);done(key);}};});
}
function aad(r:Pick<DraftEnvelope,"scope"|"hash"|"revision"|"token"|"updatedAt">){return new TextEncoder().encode(JSON.stringify([r.scope,r.hash,r.revision,r.token,r.updatedAt]));}
export async function decodeDraft(record:DraftEnvelope):Promise<string>{
  const key=await localKey(record.scope,false);
  const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv:record.iv,additionalData:aad(record)},key,record.cipher);
  return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
export async function writeDraft(scope:string,hash:string,revision:number,expected:string|null,payload:LocalEstimateDraft):Promise<DraftEnvelope>{
  const raw=JSON.stringify(payload);const bytes=new TextEncoder().encode(raw);
  if(bytes.byteLength>DRAFT_BYTES)throw new Error("Szkic przekracza 2 MiB.");
  const key=await localKey(scope,true);
  const partial={scope,hash,revision,token:crypto.randomUUID(),updatedAt:Date.now(),iv:crypto.getRandomValues(new Uint8Array(12))};
  const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv:partial.iv,additionalData:aad(partial)},key,bytes);
  const next={...partial,cipher};
  await changeDraft(scope,expected,next);
  return next;
}
export async function changeDraft(scope:string,expected:string|null,next:DraftEnvelope|null):Promise<void>{
  return transact("drafts","readwrite",(s,done,fail)=>{
    const r=s.get(scope);r.onsuccess=()=>{
      const current=r.result;
      if(current!==undefined&&!validEnvelope(current,scope)){fail(new Error("Uszkodzony zapis lokalny."));return;}
      if((current?.token??null)!==expected){fail(new DraftConflict("Inna karta zmieniła szkic. Nie nadpisano jej pracy."));return;}
      if(next){if(!validEnvelope(next,scope)){fail(new Error("Nieprawidłowy szkic."));return;}s.put(next);}
      else s.delete(scope);done(undefined);
    };
  });
}
