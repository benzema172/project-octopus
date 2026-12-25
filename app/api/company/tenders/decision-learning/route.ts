import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {learningExamples,DECISION_HISTORY_LIMIT,AWARD_HISTORY_LIMIT,type DecisionRecord,type LearningCase} from "../../../../../lib/tenders/decision-learning";
import type {ResultWatchEvent} from "../../../../../lib/tenders/result-watch";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){try{
 const params=new URL(req.url).searchParams;
 if(params.getAll("workspaceId").length!==1)return reply({error:"Nieprawidłowy zakres."},400);
 const user=await getRequestUser(req);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 const workspaceId=params.get("workspaceId");
 if(!workspaceId||!uuid.test(workspaceId)||!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu."},403);
 const db=createServiceSupabaseClient(),now=new Date();
 const [decisions,awards]=await Promise.all([
  db.from("tender_events").select("id,tender_id,created_at,from_status:detail->>from,to_status:detail->>to").eq("workspace_id",workspaceId).eq("actor_id",user.id).eq("kind","case_changed").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(DECISION_HISTORY_LIMIT+1),
  db.from("tender_events").select("id,tender_id,kind,detail,created_at").eq("workspace_id",workspaceId).eq("kind","market_award_logged").order("created_at",{ascending:false}).order("id",{ascending:false}).limit(AWARD_HISTORY_LIMIT+1)
 ]);
 if(decisions.error||awards.error)throw Error();
 const ds=(decisions.data??[]) as unknown as DecisionRecord[],as=(awards.data??[]) as unknown as ResultWatchEvent[];
 const ids=[...new Set([...ds.slice(0,DECISION_HISTORY_LIMIT),...as.slice(0,AWARD_HISTORY_LIMIT)].map(x=>x.tender_id).filter(id=>typeof id==="string"&&uuid.test(id)))];
 // Bounded batches avoid oversize REST URLs and never read case documents or notes.
 const rows:LearningCase[]=[];
 for(let i=0;i<ids.length;i+=75){
  const cases=await db.from("tender_cases").select("id,title,status,reference,offer_deadline,source_url,procedure_url,source_revision_published_at").eq("workspace_id",workspaceId).in("id",ids.slice(i,i+75)).limit(75);
  if(cases.error)throw Error();rows.push(...((cases.data??[]) as unknown as LearningCase[]));
 }
 return reply({history:learningExamples(rows,ds,as,now)});
 }catch{return reply({error:"Nie udało się odczytać historii decyzji."},500);}}
