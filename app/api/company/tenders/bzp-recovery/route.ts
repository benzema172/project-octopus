import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {enrichStoredTenderValues} from "@/lib/tenders/tender-value-enrichment";
import {exactBzpSelection,fetchExactBzpDraft,BzpRecoveryError,type ExactBzpRecoveryProfile} from "@/lib/tenders/bzp-recovery-live";
export const runtime="nodejs";
export const maxDuration=30;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store",...(status===429&&{"Retry-After":"60"})}});
async function smallBody(request:Request){
 const limit=4096,declared=request.headers.get("content-length");
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit)||!request.body)throw new BzpRecoveryError("Nieprawidłowe żądanie.");
 const reader=request.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw new BzpRecoveryError("Nieprawidłowe żądanie.");}parts.push(value);}}finally{reader.releaseLock();}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(parts)));}catch{throw new BzpRecoveryError("Nieprawidłowe żądanie.");}
}
export async function POST(request:Request){try{
 const query=new URL(request.url).searchParams,workspaceId=query.get("workspaceId")??"";
 if(!uuid.test(workspaceId)||[...query.keys()].join(",")!=="workspaceId")return reply({error:"Nieprawidłowa firma."},400);
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone źródło żądania."},403);
 const user=await getRequestUser(request);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 if(!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"write"}))return reply({error:"Brak dostępu."},403);
 const b=await smallBody(request);
 if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["action","selection","digest","confirmed"].includes(k))||!["preview","admit"].includes(b.action))return reply({error:"Nieprawidłowe żądanie."},400);
 const now=new Date(),selection=exactBzpSelection(b.selection,now);
 if(b.action==="admit"&&(b.confirmed!==true||typeof b.digest!=="string"||!/^([a-f0-9]{64})$/.test(b.digest)))return reply({error:"Wymagany aktualny podgląd i potwierdzenie."},400);
 const db=createServiceSupabaseClient();
 const profile=await db.from("tender_settings").select("enabled,radius_km,center_lat,center_lon,area_label,sources,keywords,industries,updated_at").eq("workspace_id",workspaceId).maybeSingle();
 if(profile.error)return reply({error:"Nie udało się odczytać profilu."},500);
 if(!profile.data?.enabled||!Array.isArray(profile.data?.sources)||!profile.data.sources.includes("bzp"))return reply({error:"Najpierw zapisz aktywny profil BZP."},400);
 // Durable global budget claims at most one exact five-record batch/minute.
 // No network access before auth, validated selection, profile and claim.
 const claim=await db.rpc("claim_bzp_exact_recovery",{p_workspace_id:workspaceId});
 if(claim.error)return reply({error:"Brak dostępnej kontroli limitu; nie odczytano BZP."},503);
 if(claim.data?.state!=="claimed")return reply({error:claim.data?.state==="scan_window"?"Trwa skan lub zbliża się wieczorny przebieg. Spróbuj po jego zakończeniu.":"Odzyskiwanie BZP jest ograniczone czasowo; spróbuj po minucie.",state:claim.data?.state},429);
 const review=await fetchExactBzpDraft(selection,profile.data as ExactBzpRecoveryProfile,fetch,now);
 // No title-only matches. Avoid embedding strings with query grammar by
 // separate exact field comparisons; DB checks again under an atomic lock.
 const existingById=await db.from("tender_cases").select("id,source,external_id,reference,status").eq("workspace_id",workspaceId).eq("source","bzp").eq("external_id",review.original.id).limit(2);
 const existingByRef=await db.from("tender_cases").select("id,source,external_id,reference,status").eq("workspace_id",workspaceId).eq("reference",review.original.reference).limit(2);
 const deferredById=await db.from("tender_deferred_discovery").select("external_id").eq("workspace_id",workspaceId).eq("source","bzp").eq("external_id",review.original.id).limit(1);
 const deferredByRef=await db.from("tender_deferred_discovery").select("external_id").eq("workspace_id",workspaceId).eq("source","bzp").eq("notice->>reference",review.original.reference).limit(1);
 if(existingById.error||existingByRef.error||deferredById.error||deferredByRef.error)return reply({error:"Nie udało się uzgodnić tożsamości postępowania."},500);
 const existing=[...new Map([...(existingById.data??[]),...(existingByRef.data??[])].map(r=>[r.id,r])).values()];
 const status=existing.length?"existing":deferredById.data?.length||deferredByRef.data?.length?"deferred":"ready";
 if(b.action==="preview")return reply({...review,status,existing});
 if(status!=="ready")return reply({error:"Postępowanie już istnieje albo jest w kolejce. Nie zmieniono żadnych danych."},409);
 if(b.digest!==review.digest)return reply({error:"Treść ogłoszenia lub profil zmieniły się. Pobierz nowy podgląd."},409);
 const rpc=await db.rpc("admit_bzp_recovery",{p_workspace_id:workspaceId,p_actor_id:user.id,p_settings_version:review.settingsVersion,p_now:now.toISOString(),p_data:{
  external_id:review.original.id,reference:review.original.reference,title:review.original.title,buyer:review.original.buyer,source_url:review.original.sourceUrl,procedure_url:review.original.procedureUrl,
  published_at:review.original.publishedAt,original_deadline:review.original.historicalDeadline,effective_deadline:review.effectiveDeadline,original_sha256:review.original.sha256,
  work_location:review.worksite,latitude:review.latitude,longitude:review.longitude,location_accuracy_km:review.accuracyKm,distance_km:review.distanceKm,location_registry:review.registry,parcel:review.parcel,revisions:review.revisions}});
 if(rpc.error)return reply({error:"Nie udało się bezpiecznie zapisać oryginału i historii. Nie potwierdzono operacji."},500);
 if(rpc.data?.state!=="created")return reply({error:"Nie zapisano: konflikt, termin, kolejka lub zmieniony profil. Odśwież podgląd.",state:rpc.data?.state},409);
 // The authenticated, confirmed original and its exact digest are also
 // the provenance for its amount and referenced plan. Store only source
 // facts, not a manual attestation or any guessed plan amount. Admission
 // has already committed; report separately if fact evidence fails.
 let factEvidenceStatus="saved";
 if(review.facts?.officialValue!==null&&review.facts?.officialValue!==undefined||review.facts?.plan){
  try{
   if(review.facts.officialValue!==null){await enrichStoredTenderValues(db,workspaceId,[{source:"bzp",external_id:review.original.id,source_url:review.original.sourceUrl,official_value_pln:Number(review.facts.officialValue),official_bzp_value_field:review.facts.officialBzpValueField}],now);}
   const event=await db.from("tender_events").insert({workspace_id:workspaceId,tender_id:rpc.data.id,kind:"required_fact_source_checked",detail:{state:"matched",source_url:review.original.sourceUrl,notice_external_id:review.original.id,notice_title:review.original.title,notice_buyer_name:review.original.buyer,notice_published_at:review.original.publishedAt,source_sha256:review.original.sha256,official_amount_found:review.facts.officialValue!==null,...(review.facts.plan&&{original_plan_reference:review.facts.plan})}});
   if(event.error)throw event.error;
  }catch{factEvidenceStatus="partial";}
 }
 return reply({ok:true,id:rpc.data.id,deadline:rpc.data.offer_deadline,factEvidenceStatus},201);
 }catch(e){return reply({error:e instanceof BzpRecoveryError?e.message:"Nie udało się bezpiecznie odczytać wybranych ogłoszeń BZP."},400);}}
