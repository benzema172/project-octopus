import { NextResponse } from "next/server";
import {getRequestUser} from "@/lib/auth";
import {hasDomainAccess} from "@/lib/authorization";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {fetchFreeCatalog,FreeAiError,parseFreeAiInput,runFreeAi,isGeminiFreeModel} from "@/lib/tenders/free-ai";
import {geminiFreeConfig,geminiFreeCatalog,runGeminiFree} from "@/lib/tenders/gemini-free";
import {openRouterStatus,openRouterSecret,verifyOpenRouterKey} from "@/lib/tenders/openrouter-vault";
import {INFERENCE_PRESETS,inputSize,inferenceGuard,InferenceBudgetError,unknownUsage,type InferenceReceipt} from "../../../../../lib/tenders/inference-budget";
export const runtime="nodejs";
export const maxDuration=90;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function provider(request:Request){const p=new URL(request.url).searchParams.get("provider")??"openrouter";if(p!=="openrouter"&&p!=="gemini")throw new FreeAiError("Nieznany dostawca.",400);return p;}
// Local concurrency throttle is supplementary; provider's hard free-model quota is authoritative.
const starts=new Map<string,number>(), pending=new Set<string>();
async function auth(request:Request){
  const workspaceId=new URL(request.url).searchParams.get("workspaceId")??"";
  if(!uuid.test(workspaceId))throw new FreeAiError("Nieprawidłowy identyfikator firmy.",400);
  const u=await getRequestUser(request);
  if(!u)throw new FreeAiError("Brak aktywnej sesji.",401);
  if(!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"admin"}))throw new FreeAiError("Brak uprawnień administratora Przetargów.",403);
  return workspaceId;
}
function fail(err:unknown){return err instanceof FreeAiError?reply({error:err.message},err.status):reply({error:"Nie udało się wykonać operacji darmowego AI."},503);}
export async function GET(request:Request){
  try{
    const workspace=await auth(request);
    const preview=new URL(request.url).searchParams.get("catalog")==="1";
    if(provider(request)==="gemini"){
      const config=geminiFreeConfig();
      if(!config||!preview)return reply({enabled:false,models:[]});
      return reply({enabled:true,models:await geminiFreeCatalog(config),checkedAt:new Date().toISOString(),billingVerified:true});
    }
    // Merely opening the module never fetches a provider catalog. Explicit preview permits the public, anonymous model list even without a key.
    // Catalog preview is anonymous and remains useful even if the vault migration
    // has not yet been applied; no decryption or provider key metadata call.
    const status=await openRouterStatus(workspace).catch(()=>null);
    if(!status?.configured&&!preview)return reply({enabled:false,models:[]});
    return reply({enabled:status?.configured===true,models:await fetchFreeCatalog(),checkedAt:new Date().toISOString()});
  }catch(err){return fail(err);}
}
export async function POST(request:Request){
  const started=Date.now();
  let receipt:InferenceReceipt|undefined,guard:ReturnType<typeof inferenceGuard>|undefined;
  try{
    const workspace=await auth(request);
    if(request.headers.get("sec-fetch-site")==="cross-site"||(request.headers.get("origin")!==null&&request.headers.get("origin")!==new URL(request.url).origin))throw new FreeAiError("Żądanie spoza aplikacji.",403);
    const selected=provider(request),google=selected==="gemini"?geminiFreeConfig():null;
    if(selected==="gemini"&&!google)throw new FreeAiError("Darmowe AI nie zostało włączone przez administratora serwera.",503);
    if(request.headers.get("content-type")?.split(";")[0]!=="application/json")throw new FreeAiError("Wymagany JSON.",400);
    // Bounded stream before parsing; no logs or persistence of prompts.
    const reader=request.body?.getReader();if(!reader)throw new FreeAiError("Brak treści.",400);
    const decoder=new TextDecoder();let size=0,text="";
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>24000)throw new FreeAiError("Przekroczono limit treści.",413);text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
    let input;try{input=parseFreeAiInput(JSON.parse(text),selected==="gemini"?isGeminiFreeModel:undefined);}catch{throw new FreeAiError("Wybierz aktualny darmowy model i zadanie; potwierdź publiczny fragment w wybranym budżecie (15–5000 znaków).",400);}
    const limits=INFERENCE_PRESETS[input.budget];
    const callLimit=selected==="gemini"?8:3;
    guard=inferenceGuard(limits.ms,callLimit,request.signal,started);
    receipt={provider:selected,task:input.task,model:input.model,preset:input.budget,...inputSize(input.fragment),fragments:1,pages:null,outputLimit:limits.output,timeLimitMs:limits.ms,calls:0,callLimit,generationAttempts:0,elapsedMs:0,status:"failed",reason:"unverified",usage:unknownUsage,costUsd:null,costEvidence:"unknown"};
    guard.check();
    const openrouter=selected==="openrouter"?await guard.wait(openRouterSecret(workspace)):null;
    if(selected==="openrouter"&&!openrouter)throw new FreeAiError("Połącz klucz OpenRouter w ustawieniach Przetargów.",503);
    const now=Date.now();for(const [id,at] of starts)if(now-at>60000&&!pending.has(id))starts.delete(id);
    if(pending.has(workspace)||now-(starts.get(workspace)??0)<15000||starts.size>=300)throw new FreeAiError("Poczekaj przed kolejną analizą.",429);
    starts.set(workspace,now);pending.add(workspace);
    try{
      let result;
      if(selected==="gemini"&&google)result=await guard.wait(runGeminiFree(input,google,guard.fetch));
      else{
        if(!openrouter)throw new FreeAiError("Nie potwierdzono klucza OpenRouter.",503);
        await guard.wait(verifyOpenRouterKey(openrouter,guard.fetch));
        result=await guard.wait(runFreeAi(input,openrouter,guard.fetch));
      }
      receipt={...receipt,...guard.stats(),usage:result.usage,costUsd:result.costUsd,costEvidence:selected==="gemini"?"billing-disabled-project":"provider-zero",status:result.truncated|| (result.usage.output??0)>limits.output?"partial":"complete",reason:result.truncated||(result.usage.output??0)>limits.output?"truncated":"completed"};
      return reply({...result,receipt});
    }finally{pending.delete(workspace);}
  }catch(err){
    if(receipt&&guard){
      const reason=err instanceof InferenceBudgetError?err.reason:err instanceof FreeAiError&&err.status===429?"quota":err instanceof FreeAiError&&err.status===413?"budget":request.signal.aborted?"cancelled":err instanceof Error&&["TimeoutError","AbortError"].includes(err.name)?"timeout":"unverified";
      receipt={...receipt,...guard.stats(),status:"failed",reason};
      return reply({error:err instanceof FreeAiError||err instanceof InferenceBudgetError?err.message:"Zadanie AI nie zostało ukończone. Nie uruchomiono ponowienia.",receipt},err instanceof InferenceBudgetError?(err.reason==="timeout"?504:err.reason==="cancelled"?499:413):err instanceof FreeAiError?err.status:503);
    }
    return fail(err);
  }
}
