import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {createHash} from "node:crypto";
import {marketObservationId} from "@/lib/tenders/market-observation";
import {drawingEstimateIndex} from "@/lib/tenders/drawing-estimate-links";
import type {EstimateInput} from "@/lib/tenders/estimates";
import {collectLocalDocumentPassages} from "@/lib/tenders/local-document-semantic";
import {PROJECT_LINK_KIND,PROJECT_UNLINK_KIND,PROJECT_LINK_EVENT_LIMIT,PROJECT_LINK_ACTIVE_LIMIT,PROJECT_LINK_BODY_LIMIT,PROJECT_DOCUMENT_LIMIT,projectLinkUuid,projectDocumentKey,reviewProjectLink,projectLinkIdentity,readProjectLinkEvents,sameProjectLink,readReviewedProjectLink,overlappingExtraction,type ProjectLinkEvent} from "@/lib/tenders/reviewed-project-links";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const hash=(x:string)=>createHash("sha256").update(x).digest("hex");
async function authorize(req:Request,w:unknown,t:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!projectLinkUuid(w)||!projectLinkUuid(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,workspaceId:w,tenderId:t,user} as const;
}
type Db=ReturnType<typeof createServiceSupabaseClient>;
async function readContext(db:Db,w:string,t:string){
 const [c,rev,docs,events]=await Promise.all([
  db.from("tender_cases").select("id,status").eq("workspace_id",w).eq("id",t).maybeSingle(),
  db.from("tender_estimate_revisions").select("revision,snapshot").eq("workspace_id",w).eq("tender_id",t).order("revision",{ascending:false}).limit(1).maybeSingle(),
  db.from("tender_documents").select("id,title,version,created_at,content_excerpt,source_url",{count:"exact"}).eq("workspace_id",w).eq("tender_id",t).order("created_at",{ascending:false}).limit(PROJECT_DOCUMENT_LIMIT),
  db.from("tender_events").select("id,kind,detail,created_at",{count:"exact"}).eq("workspace_id",w).eq("tender_id",t).in("kind",[PROJECT_LINK_KIND,PROJECT_UNLINK_KIND]).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(PROJECT_LINK_EVENT_LIMIT+1)
 ]);
 if(c.error||rev.error||docs.error||events.error||docs.count===null||events.count===null||!Number.isSafeInteger(docs.count)||!Number.isSafeInteger(events.count))throw Error();
 if(!c.data)return null;
 const index=drawingEstimateIndex(rev.data?{...rev.data.snapshot,revision:rev.data.revision} as EstimateInput:{revision:0,rows:[],labor_rate:30,overhead:0,profit:0});
 const documentKey=docs.count===(docs.data??[]).length?projectDocumentKey(docs.data??[]):null,digest=documentKey===null?null:hash(documentKey);
 const passages=collectLocalDocumentPassages(docs.data??[]).passages;
 const rawHistory=readProjectLinkEvents((events.data??[]) as ProjectLinkEvent[],index,digest,passages);
 const complete=events.count===(events.data??[]).length;
 const history={...rawHistory,partial:rawHistory.partial||!complete,writable:rawHistory.writable&&complete};
 return {c:c.data,index,passages,documentKey,digest,history,eventCount:events.count};
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if(p.getAll("workspaceId").length!==1||p.getAll("tenderId").length!==1)return reply({error:"Nieprawidłowy zakres."},400);
 const a=await authorize(req,p.get("workspaceId"),p.get("tenderId"),"read");if(!a.ok)return a.response;
 const ctx=await readContext(createServiceSupabaseClient(),a.workspaceId,a.tenderId);
 if(!ctx)return reply({error:"Nie znaleziono sprawy."},404);
 const {history,index,documentKey}=ctx;
 return reply({links:history.links,revision:index.revision,documentKey,partial:history.partial,invalid:history.invalid,writable:history.writable&&documentKey!==null&&index.valid&&index.revision>0&&["detailed","priced"].includes(ctx.c.status)});
 }catch{return reply({error:"Nie udało się odczytać mapy projektu."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 if(Number(req.headers.get("content-length")||0)>PROJECT_LINK_BODY_LIMIT)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{
  const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);
  const dec=new TextDecoder();let size=0,raw="";
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>PROJECT_LINK_BODY_LIMIT)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
  b=JSON.parse(raw);
  if(!b||typeof b!=="object"||Array.isArray(b)||!(b.action==="review"||b.action==="revoke")||Object.keys(b).some(k=>!(b.action==="review"?["workspaceId","tenderId","action","proposal"]:["workspaceId","tenderId","action","targetId","confirmed"]).includes(k)))throw Error();
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await authorize(req,b.workspaceId,b.tenderId,"write");if(!a.ok)return a.response;
 const {workspaceId:w,tenderId:t,user}=a,db=createServiceSupabaseClient(),ctx=await readContext(db,w,t);
 if(!ctx)return reply({error:"Nie znaleziono sprawy."},404);
 if(!["detailed","priced"].includes(ctx.c.status))return reply({error:"Mapa dostępna do edycji po drugiej akceptacji."},409);
 if(!ctx.history.writable)return reply({error:"Rejestr niepełny, niepoprawny lub przekracza limit. Nie zapisano zmiany."},409);
 let id:string,kind:string,detail:Record<string,unknown>;
 if(b.action==="review"){
  const link=ctx.digest?reviewProjectLink(b.proposal,ctx.index,ctx.documentKey,ctx.digest,ctx.passages):null;
  if(!link)return reply({error:"Zmieniono dokumenty lub kosztorys albo nie potwierdzono dokładnego źródła. Odśwież i sprawdź."},409);
  const key=projectLinkIdentity(link),active=ctx.history.links.find(x=>projectLinkIdentity(x.link)===key);
  if(active){if(!sameProjectLink(active.link,link))return reply({error:"Ten punkt ma inne zapisane dane. Najpierw go zweryfikuj."},409);return reply({saved:true,duplicate:true,id:active.id});}
  if(ctx.history.links.some(x=>x.status==="current"&&overlappingExtraction(x.link,link)))return reply({error:"Ten obszar tej pozycji jest już powiązany innym odczytem. Sprawdź zapis lub cofnij go przed ponownym zatwierdzeniem."},409);
  // Preserve at least one history slot to revoke. Refuse once bounded ledger is full.
  if(ctx.history.links.length>=PROJECT_LINK_ACTIVE_LIMIT||ctx.eventCount+ctx.history.links.length+2>PROJECT_LINK_EVENT_LIMIT)return reply({error:"Limit mapy: 400 powiązań i 800 zdarzeń historii."},409);
  const generation=(ctx.history.history.get(key)??0)+1;
  id=marketObservationId(w,t,PROJECT_LINK_KIND,hash(key)+":"+generation);kind=PROJECT_LINK_KIND;detail={link,generation};
 }else{
  if(!projectLinkUuid(b.targetId)||b.confirmed!==true)return reply({error:"Wymagane potwierdzenie cofnięcia."},400);
  if(!ctx.history.links.some(x=>x.id===b.targetId))return reply({error:"Powiązanie nie jest aktywne. Odśwież mapę."},409);
  id=marketObservationId(w,t,PROJECT_UNLINK_KIND,b.targetId);kind=PROJECT_UNLINK_KIND;detail={targetId:b.targetId};
 }
 const save=await db.from("tender_events").insert({id,workspace_id:w,tender_id:t,actor_id:user.id,kind,detail});
 if(save.error){
  if(save.error.code!=="23505")throw Error();
  const old=await db.from("tender_events").select("detail").eq("workspace_id",w).eq("tender_id",t).eq("kind",kind).eq("id",id).maybeSingle();
  if(old.error||!old.data)throw Error();
  if(kind===PROJECT_LINK_KIND){
   const prior=readReviewedProjectLink(old.data.detail?.link),next=readReviewedProjectLink(detail.link);
   if(!prior||!next||!sameProjectLink(prior,next)||old.data.detail?.generation!==detail.generation)return reply({error:"Konflikt równoległego zapisu. Odśwież mapę."},409);
  }else if(old.data.detail?.targetId!==detail.targetId)return reply({error:"Konflikt równoległego cofnięcia."},409);
 }
 // A concurrent edit can make this record stale; the read route always rechecks
 // the saved document/version snapshot and never silently migrates it.
 return reply({saved:true,duplicate:Boolean(save.error),id});
 }catch{return reply({error:"Nie udało się zapisać mapy projektu."},500);}}
