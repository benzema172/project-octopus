import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {marketObservationId} from "@/lib/tenders/market-observation";
import {PLATFORM_MESSAGE_KIND,PLATFORM_MESSAGE_LIMIT,readPlatformMessage,reviewPlatformMessage,samePlatformMessage,type PlatformMessageCase} from "@/lib/tenders/platform-messages";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const validId=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const fields="id,title,reference,procedure_url,source_url";
async function authorize(req:Request,w:unknown,t:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!validId(w)||!validId(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,user,workspaceId:w,tenderId:t} as const;
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if(p.getAll("workspaceId").length!==1||p.getAll("tenderId").length!==1)return reply({error:"Nieprawidłowy zakres."},400);
 const auth=await authorize(req,p.get("workspaceId"),p.get("tenderId"),"read");if(!auth.ok)return auth.response;
 const {workspaceId,tenderId}=auth,db=createServiceSupabaseClient();
 const c=await db.from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(c.error)throw Error();if(!c.data)return reply({error:"Nie znaleziono sprawy."},404);
 const list=await db.from("tender_events").select("id,detail,created_at").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("kind",PLATFORM_MESSAGE_KIND).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(PLATFORM_MESSAGE_LIMIT+1);
 if(list.error)throw Error();
 const rows=(list.data??[]).slice(0,PLATFORM_MESSAGE_LIMIT).flatMap(e=>{
  const d=readPlatformMessage(e.detail);if(!d)return [];
  return [{id:e.id,createdAt:e.created_at,reference:d.reference,type:d.type,receivedAt:d.receivedAt,verification:d.verification}];
 });
 return reply({rows,partial:(list.data??[]).length>PLATFORM_MESSAGE_LIMIT,invalid:Math.min((list.data??[]).length,PLATFORM_MESSAGE_LIMIT)-rows.length});
 }catch{return reply({error:"Nie udało się odczytać rejestru powiadomień."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const cap=4096;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{
  const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);
  const dec=new TextDecoder();let size=0,raw="";
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
  b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["workspaceId","tenderId","message"].includes(k)))throw Error();
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const auth=await authorize(req,b.workspaceId,b.tenderId,"write");if(!auth.ok)return auth.response;
 const {workspaceId,tenderId,user}=auth,db=createServiceSupabaseClient();
 const c=await db.from("tender_cases").select(fields).eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(c.error)throw Error();if(!c.data)return reply({error:"Nie znaleziono sprawy."},404);
 const d=reviewPlatformMessage(b.message,c.data as PlatformMessageCase);
 if(!d)return reply({error:"Sprawdź numer, publiczny adres karty, datę i potwierdzenie. Dane muszą odpowiadać bieżącej sprawie."},409);
 // Same message in this workspace cannot be attached to a different case or
 // silently reclassified. Deterministic PK handles concurrent requests.
 const id=marketObservationId(workspaceId,workspaceId,PLATFORM_MESSAGE_KIND,d.digest);
 const saved=await db.from("tender_events").insert({id,workspace_id:workspaceId,tender_id:tenderId,actor_id:user.id,kind:PLATFORM_MESSAGE_KIND,detail:d});
 if(saved.error){
  if(saved.error.code!=="23505")throw Error();
  const old=await db.from("tender_events").select("tender_id,detail").eq("workspace_id",workspaceId).eq("id",id).eq("kind",PLATFORM_MESSAGE_KIND).maybeSingle();
  if(old.error)throw Error();
  if(old.data?.tender_id!==tenderId||!samePlatformMessage(old.data?.detail,d))return reply({error:"Identyfikator wiadomości już przypisano z innymi danymi. Nie zmieniono zapisu."},409);
 }
 return reply({saved:true,duplicate:Boolean(saved.error)});
 }catch{return reply({error:"Nie udało się zapisać powiadomienia."},500);}}
