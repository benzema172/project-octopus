import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {readTenderUpload,TenderIntakeError} from "@/lib/tenders/document-intake";
import {extractOpeningPdf,matchesOpeningCase} from "@/lib/tenders/market-opening-pdf";
export const runtime="nodejs";
export const maxDuration=30;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export async function POST(request:Request){try{
 const u=await getRequestUser(request);if(!u)return reply({error:"Brak aktywnej sesji."},401);
 const url=new URL(request.url),workspaceId=url.searchParams.get("workspaceId")??"",tenderId=url.searchParams.get("tenderId")??"",origin=request.headers.get("origin");
 if(origin&&origin!==url.origin)return reply({error:"Niedozwolone źródło żądania."},403);
 if(!uuid.test(workspaceId)||!uuid.test(tenderId)||!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"read"}))return reply({error:"Brak dostępu."},403);
 const result=await createServiceSupabaseClient().from("tender_cases").select("reference,procedure_url,source_url").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(result.error)return reply({error:"Nie odczytano sprawy."},503);if(!result.data)return reply({error:"Nie znaleziono sprawy."},404);
 const preview=await extractOpeningPdf(await readTenderUpload(request));if(!matchesOpeningCase(preview,result.data))return reply({error:"Numer sprawy lub potwierdzony link nie odpowiada temu postępowaniu."},409);
 return reply(preview);
 }catch(e){return reply({error:e instanceof TenderIntakeError?e.message:"Nie udało się rozpoznać pełnej tabeli otwarcia. Obsługiwany jest jednokartkowy PDF z tekstem (do 2 MB); użyj ręcznego wprowadzenia."},400);}}
