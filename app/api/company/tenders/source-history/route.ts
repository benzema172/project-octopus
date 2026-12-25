import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {buildSourceHistory,historyBounds,NEXUS_RETENTION_HOURS,SOURCE_HISTORY_LIMIT} from "@/lib/tenders/source-history";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){try{
 const user=await getRequestUser(req);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 const p=new URL(req.url).searchParams,id=p.get("workspaceId")??"",period=p.get("days")??"30";
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)||p.getAll("workspaceId").length!==1||p.getAll("days").length>1||!["30","90"].includes(period))return reply({error:"Nieprawidłowy zakres historii."},400);
 if(!await getWorkspaceRoleForUser(user,id)||!await hasDomainAccess({workspaceId:id,userId:user.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu."},403);
 const db=createServiceSupabaseClient(),now=new Date(),days=Number(period) as 30|90,{from}=historyBounds(now,days);
 const [runs,nexus]=await Promise.all([
 db.from("tender_scan_runs").select("run_key,status,finished_at,sources:summary->sources,bip:summary->localBipIndexes->results,bipDeferred:summary->localBipIndexes->deferred,nexus:summary->sourceHistoryNexus").eq("workspace_id",id).like("run_key","daily:%").gte("run_key","daily:"+from).order("run_key",{ascending:false}).limit(SOURCE_HISTORY_LIMIT+1),
 db.rpc("tender_open_nexus_coverage",{p_hours:NEXUS_RETENTION_HOURS})
 ]);
 if(runs.error)return reply({error:"Nie odczytano historii skanów."},500);
 return reply({history:buildSourceHistory(runs.data??[],nexus.error?null:nexus.data,now,days)});
 }catch{return reply({error:"Nie udało się odczytać historii źródeł."},500);}}
