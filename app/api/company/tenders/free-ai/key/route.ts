import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {hasDomainAccess} from "@/lib/authorization";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {FreeAiError} from "@/lib/tenders/free-ai";
import {disconnectOpenRouter,openRouterSecret,openRouterStatus,saveOpenRouterSecret,validOpenRouterKey,verifyOpenRouterKey} from "@/lib/tenders/openrouter-vault";
export const runtime="nodejs";
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function auth(request:Request){
 const workspace=new URL(request.url).searchParams.get("workspaceId")??"";
 if(!uuid.test(workspace))throw new FreeAiError("Nieprawidłowa firma.",400);
 const origin=request.headers.get("origin"),target=new URL(request.url).origin;
 if(request.headers.get("sec-fetch-site")==="cross-site"||(request.method!=="GET"&&origin!==target)||(origin!==null&&origin!==target))throw new FreeAiError("Żądanie spoza aplikacji.",403);
 const user=await getRequestUser(request);
 if(!user)throw new FreeAiError("Brak aktywnej sesji.",401);
 if(!await getWorkspaceRoleForUser(user,workspace)||!await hasDomainAccess({workspaceId:workspace,userId:user.id,domain:"investments",level:"admin"}))throw new FreeAiError("Wymagany administrator Przetargów.",403);
 return workspace;
}
function fail(err:unknown){return err instanceof FreeAiError?reply({error:err.message},err.status):reply({error:"Nie udało się potwierdzić operacji na kluczu OpenRouter."},503);}
async function body(request:Request){
 if(request.headers.get("content-type")?.split(";")[0]!=="application/json")throw new FreeAiError("Wymagany JSON.",400);
 const reader=request.body?.getReader();if(!reader)throw new FreeAiError("Brak treści.",400);
 let size=0,text="";const decoder=new TextDecoder();
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw new FreeAiError("Przekroczono limit treści.",413);text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
 try{const parsed=JSON.parse(text);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error();return parsed as Record<string,unknown>;}catch{throw new FreeAiError("Nieprawidłowy JSON.",400);}
}
export async function GET(request:Request){try{return reply(await openRouterStatus(await auth(request)));}catch(e){return fail(e);}}
export async function POST(request:Request){
 try{
  const workspace=await auth(request),x=await body(request);
  if(x.action==="verify"&&Object.keys(x).length===1){
   const key=await openRouterSecret(workspace);if(!key)throw new FreeAiError("Nie połączono klucza.",409);
   return reply({ok:true,verification:await verifyOpenRouterKey(key)});
  }
  if(x.action!=="connect"||x.dedicatedFreeAccount!==true||!validOpenRouterKey(x.key)||Object.keys(x).some(k=>!["action","dedicatedFreeAccount","key"].includes(k)))throw new FreeAiError("Wklej pełny zwykły klucz i potwierdź izolowane konto Free bez BYOK.",400);
  const verification=await verifyOpenRouterKey(x.key);
  await saveOpenRouterSecret(workspace,x.key);
  return reply({ok:true,verification,status:await openRouterStatus(workspace)});
 }catch(e){return fail(e);}
}
export async function DELETE(request:Request){
 try{const workspace=await auth(request),x=await body(request);
  if(x.confirm!==true||Object.keys(x).length!==1)throw new FreeAiError("Potwierdź odłączenie klucza.",400);
  await disconnectOpenRouter(workspace);return reply({ok:true,status:await openRouterStatus(workspace)});
 }catch(e){return fail(e);}
}
