import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {fetchRecoveryXml,prepareTedRecovery,recoveryId,TedRecoveryError,type RecoverySettings} from "@/lib/tenders/ted-recovery";
export const runtime="nodejs";
export const maxDuration=30;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function smallBody(request:Request){
 const limit=2048,declared=request.headers.get("content-length");
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit)||!request.body)throw new TedRecoveryError("Nieprawidłowe żądanie.");
 const reader=request.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw new TedRecoveryError("Nieprawidłowe żądanie.");}parts.push(value);}}finally{reader.releaseLock();}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(parts)));}catch{throw new TedRecoveryError("Nieprawidłowe żądanie.");}
}
export async function POST(request:Request){try{
 const query=new URL(request.url).searchParams,workspaceId=query.get("workspaceId")??"";
 if(!uuid.test(workspaceId)||[...query.keys()].join(",")!=="workspaceId")return reply({error:"Nieprawidłowa firma."},400);
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone źródło żądania."},403);
 const user=await getRequestUser(request);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 if(!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"write"}))return reply({error:"Brak dostępu."},403);
 const b=await smallBody(request);
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["action","originalId","changeId","digest","confirmed"].includes(k))||!["preview","admit"].includes(b.action))return reply({error:"Nieprawidłowe żądanie."},400);
 const originalId=recoveryId(b.originalId),changeId=b.changeId==null||b.changeId===""?null:recoveryId(b.changeId);
 if(changeId===originalId||b.action==="admit"&&(b.confirmed!==true||typeof b.digest!=="string"||!/^([a-f0-9]{64})$/.test(b.digest)))return reply({error:"Wymagany aktualny podgląd i potwierdzenie."},400);
 const db=createServiceSupabaseClient();
 const profile=await db.from("tender_settings").select("enabled,radius_km,center_lat,center_lon,area_label,sources,keywords,industries,updated_at").eq("workspace_id",workspaceId).maybeSingle();
 if(profile.error)return reply({error:"Nie udało się odczytać profilu."},500);
 if(!profile.data?.enabled||!Array.isArray(profile.data?.sources)||!profile.data.sources.includes("ted"))return reply({error:"Najpierw zapisz aktywny profil TED."},400);
 // Both calls are fixed exact publication URLs, never a Search API query or
 // automatic scan. No extra requests until the operator explicitly confirms.
 const original=await fetchRecoveryXml(originalId);
 const change=changeId?await fetchRecoveryXml(changeId):null;
 const now=new Date(),review=prepareTedRecovery(original,change,profile.data as RecoverySettings,now);
 // Query canonical exact ID forms + procedure reference. No title-only matches.
 const forms=Array.from({length:9},(_,i)=>originalId.split("-")[0].padStart(i+1,"0")+"-"+originalId.slice(-4));
 const existing=await db.from("tender_cases").select("id,source,external_id,reference,status").eq("workspace_id",workspaceId).or(`and(source.eq.ted,external_id.in.(${[...new Set(forms)].join(",")})),reference.eq.${review.original.procedure}`).limit(3);
 if(existing.error)return reply({error:"Nie udało się uzgodnić tożsamości postępowania."},500);
 const deferred=await db.from("tender_deferred_discovery").select("external_id").eq("workspace_id",workspaceId).eq("source","ted").or(`external_id.in.(${[...new Set(forms)].join(",")}),notice->>reference.eq.${review.original.procedure}`).limit(2);
 if(deferred.error)return reply({error:"Nie udało się sprawdzić kolejki."},500);
 const status=existing.data?.length?"existing":deferred.data?.length?"deferred":"ready";
 if(b.action==="preview"){
  const {data:_,...safe}=review;void _;
  return reply({...safe,status,existing:existing.data??[]});
 }
 if(status!=="ready")return reply({error:"Postępowanie lub jego procedura już istnieje albo jest w kolejce. Nie zmieniono żadnych danych."},409);
 if(b.digest!==review.digest)return reply({error:"Treść ogłoszenia lub profil zmieniły się. Pobierz nowy podgląd."},409);
 const rpc=await db.rpc("admit_ted_recovery",{p_workspace_id:workspaceId,p_actor_id:user.id,p_settings_version:review.settingsVersion,p_now:now.toISOString(),p_data:review.data});
 if(rpc.error){if(["42883","PGRST202"].includes(rpc.error.code))return reply({error:"Wymagana migracja TenderLoop."},503);return reply({error:"Nie udało się zapisać oryginału i historii. Nie potwierdzono operacji."},500);}
 if(rpc.data?.state!=="created")return reply({error:"Nie zapisano: konflikt, termin, kolejka lub zmieniony profil. Odśwież podgląd.",state:rpc.data?.state},409);
 return reply({ok:true,id:rpc.data.id,deadline:rpc.data.offer_deadline},201);
 }catch(e){return reply({error:e instanceof TedRecoveryError?e.message:"Nie udało się bezpiecznie odczytać wskazanego XML TED."},400);}}
