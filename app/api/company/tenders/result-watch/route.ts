import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {buildResultWatch,checkScope,RESULT_WATCH_CASE_LIMIT,RESULT_WATCH_EVENT_LIMIT,RESULT_WATCH_KINDS,RESULT_WATCH_STATUSES,type ResultWatchCase,type ResultWatchEvent} from "@/lib/tenders/result-watch";
import {marketObservationId} from "@/lib/tenders/market-observation";
import {warsawSlot} from "@/lib/tenders/policy";
import {createHash} from "node:crypto";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fields="id,title,reference,status,offer_deadline,source_url,procedure_url,source_revision_published_at";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function authorize(req:Request,workspaceId:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(typeof workspaceId!=="string"||!uuid.test(workspaceId)||!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,user,workspaceId} as const;
}
export async function GET(req:Request){try{
 const params=new URL(req.url).searchParams;
 if(params.getAll("workspaceId").length!==1)return reply({error:"Nieprawidłowy zakres."},400);
 const auth=await authorize(req,params.get("workspaceId"),"read");if(!auth.ok)return auth.response;
 const {workspaceId}=auth,now=new Date(),db=createServiceSupabaseClient();
 const cases=await db.from("tender_cases").select(fields,{count:"exact"}).eq("workspace_id",workspaceId).in("status",[...RESULT_WATCH_STATUSES]).lte("offer_deadline",now.toISOString()).order("offer_deadline",{ascending:false}).order("id",{ascending:false}).limit(RESULT_WATCH_CASE_LIMIT);
 if(cases.error||cases.count===null)throw Error();
 const rows=(cases.data??[]) as unknown as ResultWatchCase[];
 const events=rows.length?await db.from("tender_events").select("id,tender_id,kind,detail,created_at").eq("workspace_id",workspaceId).in("tender_id",rows.map(r=>r.id)).in("kind",[...RESULT_WATCH_KINDS]).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(RESULT_WATCH_EVENT_LIMIT+1):{data:[],error:null};
 if(events.error)throw Error();
 const list=(events.data??[]) as unknown as ResultWatchEvent[];
 return reply({watch:buildResultWatch(rows,list,cases.count,list.length>RESULT_WATCH_EVENT_LIMIT,now)});
 }catch{return reply({error:"Nie udało się odczytać kolejki kontroli wyników."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 if(Number(req.headers.get("content-length")||0)>6000)return reply({error:"Żądanie jest za duże."},413);
 let b:Record<string,unknown>;try{const raw=await req.text();if(raw.length>6000)return reply({error:"Żądanie jest za duże."},413);b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["workspaceId","tenderId","outcome","confirmed","scope"].includes(k)))throw Error();}catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const auth=await authorize(req,b.workspaceId,"write");if(!auth.ok)return auth.response;
 if(typeof b.tenderId!=="string"||!uuid.test(b.tenderId)||b.confirmed!==true||!["not_found","unavailable"].includes(String(b.outcome)))return reply({error:"Wymagane potwierdzenie ręcznej kontroli."},400);
 const {workspaceId,user}=auth,db=createServiceSupabaseClient(),now=new Date();
 const c=await db.from("tender_cases").select(fields).eq("workspace_id",workspaceId).eq("id",b.tenderId).maybeSingle();
 if(c.error)throw Error();if(!c.data)return reply({error:"Nie znaleziono sprawy."},404);
 const row=c.data as unknown as ResultWatchCase,scope=checkScope(row),expected=b.scope as typeof scope|null;
 if(!(RESULT_WATCH_STATUSES as readonly string[]).includes(row.status)||!scope.deadline||Date.parse(scope.deadline)>now.valueOf()||!scope.sourceUrl||!expected||expected.deadline!==scope.deadline||expected.revision!==scope.revision||expected.sourceUrl!==scope.sourceUrl)return reply({error:"Zakres lub termin uległ zmianie. Odśwież kartę."},409);
 const day=warsawSlot(now).date,minute=now.toISOString().slice(0,16),revision=createHash("sha256").update(JSON.stringify([scope,b.outcome,day,minute])).digest("hex");
 const id=marketObservationId(workspaceId,row.id,"result_watch_checked",revision);
 const details={...scope,outcome:b.outcome,day,checkDigest:revision};
 const saved=await db.from("tender_events").insert({id,workspace_id:workspaceId,tender_id:row.id,actor_id:user.id,kind:"result_watch_checked",detail:details});
 if(saved.error){
  if(saved.error.code!=="23505")throw Error();
  const old=await db.from("tender_events").select("detail").eq("workspace_id",workspaceId).eq("tender_id",row.id).eq("id",id).eq("kind","result_watch_checked").maybeSingle();
  if(old.error||old.data?.detail?.checkDigest!==revision)throw Error();
 }
 return reply({saved:true,duplicate:Boolean(saved.error)});
 }catch{return reply({error:"Nie udało się zapisać kontroli."},500);}}
