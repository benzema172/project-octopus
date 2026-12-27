import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {hasDomainAccess} from "@/lib/authorization";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {summarizeScanActivity} from "@/lib/tenders/scan-activity";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
/** Existing workspace scan run claims only; never starts a scan or reads providers. */
export async function GET(request:Request){
 try{
  const params=new URL(request.url).searchParams,workspaceId=params.get("workspaceId")??"";
  if(params.getAll("workspaceId").length!==1||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId))return reply({error:"Nieprawidłowa firma."},400);
  const user=await getRequestUser(request);
  if(!user)return reply({error:"Brak sesji."},401);
  if(!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"read"}))return reply({error:"Brak dostępu."},403);
  const db=createServiceSupabaseClient();
  const data=await db.from("tender_scan_runs").select("run_key,status,created_at,finished_at").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(20);
  if(data.error||!Array.isArray(data.data))throw Error("Scan metadata unavailable");
  return reply({activity:summarizeScanActivity(data.data,Date.now())});
 }catch{return reply({error:"Nie udało się potwierdzić bieżącego stanu skanera."},503);}
}
