import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {hasDomainAccess} from "@/lib/authorization";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {buildChangeFeed,CHANGE_KINDS,CHANGE_LIMIT} from "@/lib/tenders/change-feed";
export const runtime="nodejs";
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
function checked<T>(r:{data:T;error:unknown}){if(r.error)throw r.error;return r.data;}
export async function GET(request:Request){
 try{
  const workspaceId=new URL(request.url).searchParams.get("workspaceId")??"";
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId))return reply({error:"Nieprawidłowa firma."},400);
  const user=await getRequestUser(request);
  if(!user)return reply({error:"Brak sesji."},401);
  if(!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"read"}))return reply({error:"Brak dostępu."},403);
  const db=createServiceSupabaseClient();
  const events=checked(await db.from("tender_events").select("id,tender_id,kind,detail,created_at").eq("workspace_id",workspaceId).in("kind",[...CHANGE_KINDS]).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(CHANGE_LIMIT+1))??[];
  const slice=events.slice(0,CHANGE_LIMIT),ids=[...new Set(slice.flatMap(e=>e.tender_id?[e.tender_id]:[]))],clarifications=slice.filter(e=>e.kind==="clarification_logged").map(e=>e.id);
  const documents=slice.filter(e=>e.kind==="document_added").flatMap(e=>{const d=e.detail as Record<string,unknown>|null;return typeof d?.document_id==="string"&&/^[a-f0-9-]{36}$/i.test(d.document_id)?[d.document_id]:[];});
  const [cases,docs,resolutions,scan]=await Promise.all([
    ids.length?db.from("tender_cases").select("id,title,status").eq("workspace_id",workspaceId).in("id",ids).limit(CHANGE_LIMIT).then(r=>checked(r)??[]):[],
    documents.length?db.from("tender_documents").select("id,tender_id,title,version,source_url").eq("workspace_id",workspaceId).in("id",documents).limit(CHANGE_LIMIT).then(r=>checked(r)??[]):[],
    clarifications.length?db.from("tender_events").select("tender_id,detail").eq("workspace_id",workspaceId).eq("kind","clarification_resolved").in("detail->>event_id",clarifications).limit(CHANGE_LIMIT).then(r=>checked(r)??[]):[],
    db.from("tender_scan_runs").select("status,created_at,finished_at,summary").eq("workspace_id",workspaceId).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle().then(checked)
  ]);
  return reply({feed:buildChangeFeed(events,cases,docs,resolutions,scan)});
 }catch{return reply({error:"Nie udało się odczytać zapisanych zmian."},500);}
}
