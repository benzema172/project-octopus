import manifest from "../../public/tender-sparse-v1/manifest.json";
import {SEMANTIC_MAX_ITEMS,SEMANTIC_MAX_QUERY,SEMANTIC_MAX_TEXT,type SemanticRow} from "./local-semantic";
import type {LocalAgentItem,LocalAgentProgress} from "./local-agent-semantic";
const PATH="/tender-sparse-v1/";
export const SPARSE_MAX_ITEMS=1200;
export function sparseBatchItems(items:readonly LocalAgentItem[],offset:number){return items.slice(offset,offset+SEMANTIC_MAX_ITEMS);}
export const SPARSE_MODEL_BYTES=manifest.files.reduce((n,f)=>n+f.size,0);
async function asset(name:string,signal:AbortSignal,onBytes:(n:number)=>void){
 const spec=manifest.files.find(f=>f.name===name);if(!spec)throw Error("Nieznany zasób drugiego modelu.");
 const response=await fetch(PATH+name,{signal,credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"force-cache"});
 if(!response.ok||!response.body)throw Error("Nie udało się pobrać drugiego modelu z Octopusa.");
 const out=new Uint8Array(spec.size),reader=response.body.getReader();let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value||n+value.length>spec.size)throw Error("Nieprawidłowy rozmiar drugiego modelu.");out.set(value,n);n+=value.length;onBytes(value.length);}
  if(n!==spec.size)throw Error("Niepełny plik drugiego modelu.");
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(signal.aborted)throw Error("Pobieranie anulowane.");
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",out)),x=>x.toString(16).padStart(2,"0")).join("");
 if(digest!==spec.sha256)throw Error("Niezgodna suma SHA-256 drugiego modelu.");
 return out.buffer;
}
export function validateSparseRows(value:unknown,ids:Set<string>):SemanticRow[]{
 if(!Array.isArray(value)||value.length>ids.size)throw Error("Nieprawidłowy wynik drugiego modelu.");
 const seen=new Set<string>(),rows:SemanticRow[]=[];
 for(const raw of value){const row=raw as SemanticRow;if(!row||typeof row.id!=="string"||!ids.has(row.id)||seen.has(row.id)||typeof row.score!=="number"||!Number.isFinite(row.score)||row.score<0||row.score>1e9)throw Error("Nieprawidłowy wynik drugiego modelu.");seen.add(row.id);rows.push({id:row.id,score:row.score});}
 return rows.sort((a,b)=>b.score-a.score);
}
export function compareModelRanks(dense:readonly SemanticRow[],sparse:readonly SemanticRow[],limit=5){
 const a=dense.slice(0,limit),b=sparse.filter(x=>x.score>0).slice(0,limit),am=new Map(a.map((x,i)=>[x.id,i+1])),bm=new Map(b.map((x,i)=>[x.id,i+1]));
 const ids=[...new Set([...am.keys(),...bm.keys()])];
 return {agreement:ids.filter(id=>am.has(id)&&bm.has(id)).length,denseTop:a.length,sparseTop:b.length,items:ids.map(id=>({id,denseRank:am.get(id)??null,sparseRank:bm.get(id)??null}))};
}
export async function rankLocalSparseAgentEvidence(items:readonly LocalAgentItem[],query:string,signal:AbortSignal,onProgress:(p:LocalAgentProgress)=>void):Promise<{rows:SemanticRow[];scored:number;total:number}>{
 if(!items.length||items.length>SPARSE_MAX_ITEMS||query.trim().length<3||query.length>SEMANTIC_MAX_QUERY||items.some(i=>!i.id||i.id.length>120||!i.text.trim()||i.text.length>SEMANTIC_MAX_TEXT)||new Set(items.map(i=>i.id)).size!==items.length)throw Error("Nieprawidłowy zakres drugiego modelu.");
 if(signal.aborted)throw Error("Porównanie anulowane.");
 const ctrl=new AbortController();let worker:Worker|null=null,timer:ReturnType<typeof setTimeout>|null=null,received=0;
 const stop=()=>ctrl.abort();signal.addEventListener("abort",stop,{once:true});
 try{
  timer=setTimeout(()=>ctrl.abort(new Error("Przekroczono czas pobierania drugiego modelu.")),120000);onProgress({phase:"loading",done:0,total:SPARSE_MODEL_BYTES});
  const onBytes=(n:number)=>{received+=n;if(!ctrl.signal.aborted)onProgress({phase:"loading",done:received,total:SPARSE_MODEL_BYTES});};
  const weights=await asset("model.safetensors",ctrl.signal,onBytes),tokenizer=await asset("tokenizer.json",ctrl.signal,onBytes);if(ctrl.signal.aborted)throw Error("Porównanie anulowane.");
  const local=new Worker(PATH+"worker.mjs",{type:"module"});worker=local;
  return await new Promise((resolve,reject)=>{
   const onAbort=()=>reject(ctrl.signal.reason instanceof Error?ctrl.signal.reason:Error("Porównanie anulowane."));ctrl.signal.addEventListener("abort",onAbort,{once:true});if(ctrl.signal.aborted){onAbort();return;}
   let started=false,offset=0;const allRows:SemanticRow[]=[];
   const sendBatch=()=>local.postMessage({kind:"rank",query,items:sparseBatchItems(items,offset)});
   local.onerror=()=>reject(Error("Drugi model niedostępny na urządzeniu."));
   local.onmessage=({data})=>{
    if(ctrl.signal.aborted)return;
    if(data?.kind==="ready"&&!started){started=true;if(timer!==null)clearTimeout(timer);timer=setTimeout(()=>ctrl.abort(Error("Przekroczono czas drugiego porównania.")),60000);onProgress({phase:"ranking",done:0,total:items.length});sendBatch();return;}
    if(data?.kind!=="result"||!started){reject(Error("Drugi model nie zwrócił prawidłowej odpowiedzi."));return;}
    try{const batch=sparseBatchItems(items,offset);allRows.push(...validateSparseRows(data.rows,new Set(batch.map(i=>i.id))));offset+=batch.length;onProgress({phase:"ranking",done:offset,total:items.length});if(offset<items.length)sendBatch();else{allRows.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));resolve({rows:allRows,scored:allRows.length,total:items.length});}}catch(e){reject(e);}
   };
   local.postMessage({kind:"prepare",weights,tokenizer},[weights,tokenizer]);
  });
 }finally{if(timer!==null)clearTimeout(timer);worker?.terminate();signal.removeEventListener("abort",stop);}
}
