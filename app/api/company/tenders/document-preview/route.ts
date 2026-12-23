import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {extractTenderFile,intakeFilename,readTenderUpload,TenderIntakeError} from "@/lib/tenders/document-intake";
export const runtime="nodejs";
export const maxDuration=30;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){try{
 const p=new URL(request.url).searchParams,workspaceId=p.get("workspaceId")??"",tenderId=p.get("tenderId")??"";
 if(!uuid.test(workspaceId)||!uuid.test(tenderId))return reply({error:"Nieprawidłowy identyfikator."},400);
 const u=await getRequestUser(request);if(!u)return reply({error:"Brak aktywnej sesji."},401);
 if(!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"write"}))return reply({error:"Brak dostępu."},403);
 const {data,error}=await createServiceSupabaseClient().from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(error)return reply({error:"Nie udało się sprawdzić postępowania."},500);if(!data)return reply({error:"Nie znaleziono przetargu w tej firmie."},404);
 const name=intakeFilename(p.get("name")??"");return reply(await extractTenderFile(name,await readTenderUpload(request)));
 }catch(error){return reply({error:error instanceof TenderIntakeError?error.message:"Nie udało się bezpiecznie odczytać dokumentu. Spróbuj podzielić go lub zapisać jako tekst."},400);}}
