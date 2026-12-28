import {fetchSemanticAsset,SEMANTIC_BYTES,SEMANTIC_MAX_ITEMS,SEMANTIC_MAX_QUERY,SEMANTIC_MAX_TEXT,SEMANTIC_PATH,validateSemanticRows,type SemanticRow} from "./local-semantic";

export type LocalAgentItem={id:string;text:string};
export type LocalAgentProgress={phase:"loading"|"ranking";done:number;total:number};
/** One bounded, explicitly requested on-device model task. Model files are
 * public deployment assets; evidence text is sent only to a local Worker.
 * No cloud inference, no persistent worker, and no fabricated complete result. */
export async function rankLocalAgentEvidence(items:readonly LocalAgentItem[],query:string,signal:AbortSignal,onProgress:(p:LocalAgentProgress)=>void):Promise<{rows:SemanticRow[];scored:number;total:number}>{
 if(!items.length||items.length>SEMANTIC_MAX_ITEMS||query.trim().length<3||query.length>SEMANTIC_MAX_QUERY||
   items.some(i=>!i.id||i.id.length>120||!i.text.trim()||i.text.length>SEMANTIC_MAX_TEXT)||new Set(items.map(i=>i.id)).size!==items.length)throw Error("Nieprawidłowy zakres lokalnego porównania.");
 if(signal.aborted)throw Error("Porównanie anulowane.");
 const ctrl=new AbortController();let worker:Worker|null=null,timer:ReturnType<typeof setTimeout>|null=null,received=0;
 const stop=()=>ctrl.abort();
 signal.addEventListener("abort",stop,{once:true});
 try{
  timer=setTimeout(()=>ctrl.abort(new Error("Przekroczono czas przygotowania modelu.")),120_000);
  onProgress({phase:"loading",done:0,total:SEMANTIC_BYTES});
  const onBytes=(n:number)=>{received+=n;if(!ctrl.signal.aborted)onProgress({phase:"loading",done:received,total:SEMANTIC_BYTES});};
  const weights=await fetchSemanticAsset("model.safetensors",ctrl.signal,onBytes),tokenizer=await fetchSemanticAsset("tokenizer.json",ctrl.signal,onBytes);
  if(ctrl.signal.aborted)throw ctrl.signal.reason??Error("Porównanie anulowane.");
  const local=new Worker(SEMANTIC_PATH+"worker.mjs",{type:"module"});worker=local;
  return await new Promise((resolve,reject)=>{
    const stopWorker=()=>reject(ctrl.signal.reason instanceof Error?ctrl.signal.reason:Error("Porównanie anulowane."));
    ctrl.signal.addEventListener("abort",stopWorker,{once:true});
    if(ctrl.signal.aborted){stopWorker();return;}
    let started=false;local.onerror=()=>reject(Error("Nie można uruchomić lokalnego modelu na tym urządzeniu."));
    local.onmessage=({data})=>{
      if(ctrl.signal.aborted)return;
      if(data?.kind==="ready"&&!started){
        started=true;if(timer!==null)clearTimeout(timer);timer=setTimeout(()=>ctrl.abort(Error("Przekroczono czas porównania.")),60_000);
        onProgress({phase:"ranking",done:0,total:items.length});
        local.postMessage({kind:"rank",query,items});return;
      }
      if(data?.kind!=="result"||!started){reject(Error("Model nie zwrócił prawidłowej odpowiedzi."));return;}
      try{const rows=validateSemanticRows(data.rows,new Set(items.map(i=>i.id)));onProgress({phase:"ranking",done:rows.length,total:items.length});resolve({rows,scored:rows.length,total:items.length});}
      catch(e){reject(e);}
    };
    local.postMessage({kind:"prepare",weights,tokenizer},[weights,tokenizer]);
  });
 }finally{
  if(timer!==null)clearTimeout(timer);worker?.terminate();signal.removeEventListener("abort",stop);
 }
}
