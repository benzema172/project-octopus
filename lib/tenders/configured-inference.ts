import "server-only";
import {boundedJson,FreeAiError} from "./free-ai";
import {inferenceGuard,InferenceBudgetError,inputSize,providerUsage,unknownUsage,type InferenceReceipt} from "./inference-budget";
type Task="document-evidence"|"intent"|"question-drafts"|"ocr";
const FIXED={ "document-evidence":{chars:3700,bytes:12000,fragments:8,tokens:256,ms:6000},"intent":{chars:100,bytes:400,fragments:1,tokens:128,ms:6000},"question-drafts":{chars:24000,bytes:96000,fragments:12,tokens:1800,ms:6000},"ocr":{chars:0,bytes:2097152,fragments:1,tokens:8192,ms:45000}} as const;
type Payload={usageMetadata?:unknown;candidates?:Array<{finishReason?:string;content?:{parts?:Array<{text?:string;thought?:boolean}>}}>};
export async function configuredInference<T>({task,model,key,sourceTexts,fragments,pages,body,parse,signal,report,imageBytes,started}:{
 task:Task;model:string;key:string;sourceTexts:string[];fragments:number;pages:number|null;body:unknown;parse:(raw:string)=>T|null;signal?:AbortSignal;report?:(r:InferenceReceipt)=>void;imageBytes?:number;started?:number;
}):Promise<T|null>{
 const limits=FIXED[task],guard=inferenceGuard(limits.ms,1,signal,started);
 // Count only source material; system instruction / JSON envelope are additional.
 const size=sourceTexts.reduce((acc,text)=>{const s=inputSize(text);return {inputChars:acc.inputChars+s.inputChars,inputBytes:acc.inputBytes+s.inputBytes,estimatedInputTokens:acc.estimatedInputTokens+s.estimatedInputTokens};},inputSize(""));
 let receipt:InferenceReceipt={provider:"configured-gemini",task,model,preset:"fixed",...size,...(imageBytes===undefined?{}:{inputBytes:imageBytes,estimatedInputTokens:null}),fragments,pages,outputLimit:limits.tokens,timeLimitMs:limits.ms,callLimit:1,calls:0,generationAttempts:0,elapsedMs:0,status:"failed",reason:"unverified",usage:unknownUsage,costUsd:null,costEvidence:"unknown"};
 try{
  if(size.inputChars>limits.chars||(imageBytes??size.inputBytes)>limits.bytes||fragments>limits.fragments)throw new InferenceBudgetError("budget");
  const url="https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(model)+":generateContent";
  const res=await guard.fetch(url,{method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":key},body:JSON.stringify(body),redirect:"error",cache:"no-store"});
  const data=await guard.wait(boundedJson(res,256*1024)) as Payload;
  receipt.usage=providerUsage(data.usageMetadata,"gemini");
  const candidate=data.candidates?.[0],finish=candidate?.finishReason;
  if(finish&&finish!=="STOP"&&finish!=="MAX_TOKENS")return null;
  const truncated=finish!=="STOP"||(receipt.usage.output??0)>limits.tokens;
  // Partial structured selections may silently omit relevant evidence. Use
  // the existing deterministic fallback for these tasks; only OCR has an
  // explicitly incomplete preview, never a complete result.
  if(truncated){
   receipt={...receipt,status:"partial",reason:"truncated"};
   if(task!=="ocr")return null;
  }
  const raw=candidate?.content?.parts?.filter(p=>p.thought!==true).map(p=>p.text??"").join("")??"";
  const value=parse(raw);
  if(value===null)return null;
  guard.check();
  receipt={...receipt,status:truncated?"partial":"complete",reason:truncated?"truncated":"completed"};
  return value;
 }catch(e){receipt.reason=e instanceof InferenceBudgetError?e.reason:e instanceof FreeAiError&&e.status===429?"quota":e instanceof Error&&["AbortError","TimeoutError"].includes(e.name)?"timeout":"unverified";return null;}
 finally{report?.({...receipt,...guard.stats()});}
}
