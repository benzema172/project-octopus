import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {parseScopeWorkbook,readScopeMapping,readScopeUpload} from "../../../../../lib/tenders/scope-workbook";
import {parseScopePdf,readPdfScopeMapping} from "../../../../../lib/tenders/scope-pdf";
import {parseScopeAth} from "../../../../../lib/tenders/scope-ath";
export const runtime="nodejs";
export const maxDuration=20;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:Request){
 const p=new URL(request.url).searchParams,workspaceId=p.get("workspaceId")??"",tenderId=p.get("tenderId")??"";
 const origin=request.headers.get("origin");
 if(origin&&origin!==new URL(request.url).origin)return reply({error:"Niedozwolone źródło żądania."},403);
 if(!uuid.test(workspaceId)||!uuid.test(tenderId)||p.getAll("workspaceId").length!==1||p.getAll("tenderId").length!==1)return reply({error:"Nieprawidłowa firma lub postępowanie."},400);
 try{
  const actor=await getRequestUser(request);
  if(!actor)return reply({error:"Brak aktywnej sesji."},401);
  if(!await getWorkspaceRoleForUser(actor,workspaceId)||!await hasDomainAccess({workspaceId,userId:actor.id,domain:"investments",level:"write"}))return reply({error:"Brak uprawnień do importu w tej firmie."},403);
  const target=await createServiceSupabaseClient().from("tender_cases").select("id").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
  if(target.error)return reply({error:"Nie udało się potwierdzić dostępu."},500);
  if(!target.data)return reply({error:"Nie znaleziono postępowania."},404);
 }catch{return reply({error:"Nie udało się potwierdzić dostępu."},500);}
 try{
  if(p.getAll("fileName").length!==1)return reply({error:"Brak nazwy pliku."},400);
  if(p.get("format")==="pdf"){const mapping=readPdfScopeMapping(p),bytes=await readScopeUpload(request);return reply(await parseScopePdf(bytes,p.get("fileName")??"",mapping));}
  if(p.get("format")==="ath")return reply(parseScopeAth(await readScopeUpload(request),p.get("fileName")??""));
  const mapping=readScopeMapping(p),bytes=await readScopeUpload(request);
  return reply(parseScopeWorkbook(bytes,p.get("fileName")??"",mapping));
 }catch(e){return reply({error:e instanceof Error?e.message.slice(0,2000):"Nie udało się odczytać pliku."},400);}
}
