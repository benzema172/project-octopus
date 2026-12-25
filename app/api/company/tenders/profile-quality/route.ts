import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {DECISION_HISTORY_LIMIT,type DecisionRecord} from "../../../../../lib/tenders/decision-learning";
import {qualityHistory,type QualityCase} from "../../../../../lib/tenders/profile-quality";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){try{
 const params=new URL(req.url).searchParams;
 if(params.getAll("workspaceId").length!==1||[...params.keys()].some(k=>k!=="workspaceId"))return reply({error:"Nieprawidłowy zakres."},400);
 const user=await getRequestUser(req);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 const workspaceId=params.get("workspaceId");if(!workspaceId||!uuid.test(workspaceId)||!uuid.test(user.id)||!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu."},403);
 const db=createServiceSupabaseClient(),now=new Date();
 const events=await db.from("tender_events").select("id,tender_id,created_at,from_status:detail->>from,to_status:detail->>to").eq("workspace_id",workspaceId).eq("actor_id",user.id).eq("kind","case_changed").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(DECISION_HISTORY_LIMIT+1);
 if(events.error)throw Error();
 const ds=(events.data??[]) as unknown as DecisionRecord[];
 const ids=[...new Set(ds.slice(0,DECISION_HISTORY_LIMIT).map(x=>x.tender_id).filter(id=>uuid.test(id)))],rows:QualityCase[]=[];
 for(let i=0;i<ids.length;i+=75){
  const cs=await db.from("tender_cases").select("id,title,status,source,original_cpv_codes,source_revision_published_at").eq("workspace_id",workspaceId).in("id",ids.slice(i,i+75)).limit(75);
  if(cs.error)throw Error();rows.push(...((cs.data??[]) as unknown as QualityCase[]));
 }
 return reply({scope:user.id,history:qualityHistory(rows,ds,now)});
 }catch{return reply({error:"Nie udało się odczytać jakości profilu."},500);}}
