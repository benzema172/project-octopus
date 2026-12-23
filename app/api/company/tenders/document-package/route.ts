import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {readTenderUpload,TenderIntakeError} from "@/lib/tenders/document-intake";
import {packageInventory,previewPackageMember} from "@/lib/tenders/document-package";
export const runtime="nodejs";
export const maxDuration=30;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){try{
 const p=new URL(request.url).searchParams,workspaceId=p.get("workspaceId")??"",tenderId=p.get("tenderId")??"";
 if(!uuid.test(workspaceId)||!uuid.test(tenderId))return reply({error:"Nieprawidłowy identyfikator."},400);
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone źródło żądania."},403);
 const u=await getRequestUser(request);if(!u)return reply({error:"Brak aktywnej sesji."},401);
 if(!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"write"}))return reply({error:"Brak dostępu."},403);
 const {data,error}=await createServiceSupabaseClient().from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(error)return reply({error:"Nie udało się sprawdzić postępowania."},500);if(!data)return reply({error:"Nie znaleziono przetargu w tej firmie."},404);
 const mode=p.get("mode"),path=p.get("path")??"",archive=p.get("archiveSha256")??"",hash=p.get("sha256")??"";
 if(mode!=="inventory"&&(mode!=="preview"||!path||path.length>250||!(/^[a-f0-9]{64}$/.test(archive))||!(/^[a-f0-9]{64}$/.test(hash))))return reply({error:"Nieprawidłowy tryb lub identyfikator pliku."},400);
 const bytes=await readTenderUpload(request);return reply(mode==="inventory"?packageInventory(bytes):await previewPackageMember(bytes,archive,path,hash));
 }catch(error){return reply({error:error instanceof TenderIntakeError?error.message:"Nie udało się bezpiecznie odczytać dokumentu. Sprawdź format, wielkość i poprawność paczki ZIP."},400);}}
