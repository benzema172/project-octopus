import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {previewOfficialNotice} from "@/lib/tenders/official-notice";
import {TenderIntakeError} from "@/lib/tenders/document-intake";
export const runtime="nodejs";
export const maxDuration=30;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){try{
 const p=new URL(request.url).searchParams,workspaceId=p.get("workspaceId")??"",tenderId=p.get("tenderId")??"";
 if(!uuid.test(workspaceId)||!uuid.test(tenderId)||[...p.keys()].sort().join(",")!=="tenderId,workspaceId")return reply({error:"Nieprawidłowe żądanie."},400);
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone źródło żądania."},403);
 const user=await getRequestUser(request);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 if(!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"write"}))return reply({error:"Brak dostępu."},403);
 // Some production proxies construct an empty ReadableStream for a bodyless POST.
 // Reject actual payloads, not the mere existence of that empty stream.
 const length=request.headers.get("content-length");
 if(length!==null&&length!=="0")return reply({error:"Żądanie nie może zawierać treści."},400);
 if(request.body){const reader=request.body.getReader();try{for(let i=0;i<2;i++){const {done,value}=await reader.read();if(done)break;if(value?.byteLength||i===1){await reader.cancel();return reply({error:"Żądanie nie może zawierać treści."},400);}}}finally{reader.releaseLock();}}
 const {data,error}=await createServiceSupabaseClient().from("tender_cases").select("source,external_id,source_url").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(error)return reply({error:"Nie udało się sprawdzić postępowania."},500);if(!data)return reply({error:"Nie znaleziono przetargu w tej firmie."},404);
 return reply(await previewOfficialNotice(data));
 }catch(error){return reply({error:error instanceof TenderIntakeError?error.message:"Nie udało się bezpiecznie pobrać i odczytać publicznego PDF. Użyj lokalnego importu."},400);}}
