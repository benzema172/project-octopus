import "server-only";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {boundedJson,FreeAiError} from "./free-ai";
const valid=(s:unknown):s is string=>typeof s==="string"&&/^sk-or-v1-[a-f0-9]{64}$/.test(s);
export const validOpenRouterKey=valid;
const record=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const envKey=(workspace:string,env:NodeJS.ProcessEnv=process.env)=>env.TENDERLOOP_FREE_AI_ENABLED==="true"&&env.TENDERLOOP_OPENROUTER_FREE_WORKSPACE_ID===workspace&&valid(env.TENDERLOOP_OPENROUTER_FREE_KEY)?env.TENDERLOOP_OPENROUTER_FREE_KEY:null;
async function rpc(name:string,args:Record<string,unknown>){
 try{const result=await createServiceSupabaseClient().rpc(name,args);if(result.error)throw new Error();return result.data;}
 catch{throw new FreeAiError("Nie udało się odczytać lub zapisać ustawień skarbca Przetargów.",503);}
}
function checkRecord(raw:unknown){const data=record(raw);if(typeof data.recorded!=="boolean"||typeof data.configured!=="boolean"||(!data.recorded&&data.configured))throw new FreeAiError("Nie potwierdzono ustawień skarbca Przetargów.",503);return data;}
export async function openRouterStatus(workspace:string){
 const row=checkRecord(await rpc("tender_free_openrouter_status",{p_workspace_id:workspace}));
 return {configured:row.configured===true||(!row.recorded&&!!envKey(workspace)),source:row.configured?"workspace":!row.recorded&&envKey(workspace)?"scoped-env":"none",updatedAt:typeof row.updated_at==="string"?row.updated_at:null};
}
export async function openRouterSecret(workspace:string){
 const row=checkRecord(await rpc("tender_free_openrouter_secret",{p_workspace_id:workspace}));
 if(row.configured){if(!valid(row.secret))throw new FreeAiError("Nie potwierdzono klucza skarbca.",503);return row.secret;}
 return row.recorded?null:envKey(workspace);
}
export async function saveOpenRouterSecret(workspace:string,key:string){
 if(!valid(key))throw new FreeAiError("Nieprawidłowy pełny klucz OpenRouter.",400);
 if(await rpc("tender_free_openrouter_set",{p_workspace_id:workspace,p_secret:key})!==true)throw new FreeAiError("Nie potwierdzono zapisu klucza.",503);
}
export async function disconnectOpenRouter(workspace:string){if(await rpc("tender_free_openrouter_disconnect",{p_workspace_id:workspace})!==true)throw new FreeAiError("Nie potwierdzono odłączenia klucza.",503);}
export async function verifyOpenRouterKey(key:string,fetcher:typeof fetch=fetch){
 if(!valid(key))throw new FreeAiError("Nieprawidłowy pełny klucz OpenRouter.",400);
 const response=await fetcher("https://openrouter.ai/api/v1/key",{method:"GET",headers:{Authorization:"Bearer "+key},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(response.status===401||response.status===403){await response.body?.cancel();throw new FreeAiError("OpenRouter nie potwierdził uprawnień klucza.",422);}
 const data=record(record(await boundedJson(response,65536)).data);
 // Use only standard inference credentials from a free-tier account. A BYOK
 // account can incur outside charges, so require zero reported BYOK spend and
 // explicit assurance on connect that provider keys are not configured.
 if(data.is_free_tier!==true||data.is_management_key!==false||data.is_provisioning_key!==false||data.byok_usage!==0)throw new FreeAiError("Wymagany zwykły klucz konta Free bez rozliczeń BYOK. Nie potwierdzono bezpiecznej konfiguracji.",422);
 const daily=record(data.free_model_daily_requests);
 const count=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
 const limit=count(daily.limit),remaining=count(daily.remaining);
 return {verified:true,freeTier:true,dailyLimit:limit,dailyRemaining:limit!==null&&remaining!==null&&remaining<=limit?remaining:null,checkedAt:new Date().toISOString()};
}
