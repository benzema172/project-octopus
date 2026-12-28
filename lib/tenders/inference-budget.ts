/** Tender-only inference accounting. No prompts, answers, credential or document IDs in receipts. */
export const INFERENCE_PRESETS = {
  short: {chars:2000, bytes:6000, output:250, ms:30000},
  standard: {chars:5000, bytes:15000, output:650, ms:65000},
} as const;
export type InferencePreset=keyof typeof INFERENCE_PRESETS;
export type Usage={input:number|null;output:number|null;total:number|null};
export type InferenceReceipt={
  provider:"openrouter"|"gemini"|"cloudflare"|"native"|"configured-gemini";
  task:string; model:string; preset:InferencePreset|"fixed"; elapsedMs:number;
  inputChars:number;inputBytes:number;estimatedInputTokens:number|null;fragments:number;
  pages:number|null;outputLimit:number|null;timeLimitMs:number;calls:number|null;callLimit:number;
  generationAttempts:number|null;status:"complete"|"partial"|"failed";
  reason:"completed"|"truncated"|"quota"|"timeout"|"cancelled"|"budget"|"unverified"|"unavailable";
  usage:Usage;costUsd:number|null;costEvidence:"provider-zero"|"billing-disabled-project"|"cloudflare-free-account"|"local-no-api"|"unknown";
};
export const unknownUsage:Usage={input:null,output:null,total:null};
const int=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
export function providerUsage(raw:unknown,provider:"openrouter"|"gemini"|"cloudflare"):Usage{
 const x=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};
 return provider!=="gemini"?{input:int(x.prompt_tokens),output:int(x.completion_tokens),total:int(x.total_tokens)}:{input:int(x.promptTokenCount),output:int(x.candidatesTokenCount),total:int(x.totalTokenCount)};
}
export function inputSize(text:string){
 const bytes=new TextEncoder().encode(text).length;
 // Conservative sizing proxy, not a tokenizer or a guaranteed upper bound.
 return {inputChars:text.length,inputBytes:bytes,estimatedInputTokens:bytes};
}
export function inferencePreset(value:unknown):InferencePreset{
 if(value===undefined)return "standard";
 if(value==="short"||value==="standard")return value;
 throw Error("Nieprawidłowy budżet zadania.");
}
export function checkInput(text:string,preset:InferencePreset){
 const b=INFERENCE_PRESETS[preset],s=inputSize(text);
 if(s.inputChars>b.chars||s.inputBytes>b.bytes)throw Error("Fragment przekracza budżet wejścia.");
 return s;
}
export class InferenceBudgetError extends Error{
 constructor(public reason:"timeout"|"cancelled"|"budget"){super(reason==="timeout"?"Przekroczono łączny czas zadania AI.":reason==="cancelled"?"Anulowano zadanie AI.":"Przekroczono budżet zadania AI.");}
}
export function inferenceGuard(limitMs:number,callLimit:number,parent?:AbortSignal,started=Date.now(),fetcher:typeof fetch=fetch){
 const deadline=started+limitMs;
 const signal=AbortSignal.any([AbortSignal.timeout(Math.max(0,deadline-Date.now())),...(parent?[parent]:[])]);
 let calls=0,generationAttempts=0;
 const check=()=>{if(parent?.aborted)throw new InferenceBudgetError("cancelled");if(signal.aborted||Date.now()>=deadline)throw new InferenceBudgetError("timeout");};
 const wait=async<T>(operation:Promise<T>):Promise<T>=>{
  // A transport that ignores abort must not allow subsequent provider calls.
  try{check();}catch(e){void operation.catch(()=>{});throw e;}
  let listener:()=>void=()=>{};
  try{const stop=new Promise<never>((_,reject)=>{listener=()=>reject(new InferenceBudgetError(parent?.aborted?"cancelled":"timeout"));signal.addEventListener("abort",listener,{once:true});});
   const result=await Promise.race([operation,stop]);check();return result;
  }finally{signal.removeEventListener("abort",listener);}
 };
 const guarded:typeof fetch=async (url,init)=>{
  check();if(calls>=callLimit)throw new InferenceBudgetError("budget");
  // Fetch accepts strings, URL objects and Requests. Count the same
  // generation even with query parameters; representation cannot bypass the cap.
  let path="";
  try{path=new URL(typeof url==="string"?url:url instanceof URL?url.href:url.url).pathname;}catch{/* invalid/relative URL is still subject to the overall call limit */}
  const generation=/\/chat\/completions$|:generateContent$/.test(path);
  if(generation&&generationAttempts>=1)throw new InferenceBudgetError("budget");
  calls++;if(generation)generationAttempts++;
  return wait(fetcher(url,{...init,signal:AbortSignal.any([signal,...(init?.signal?[init.signal]:[])])}));
 };
 return {fetch:guarded,wait,check,signal,stats:()=>({calls,generationAttempts,elapsedMs:Math.max(0,Date.now()-started)})};
}
