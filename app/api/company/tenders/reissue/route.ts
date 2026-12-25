import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {marketObservationId} from "@/lib/tenders/market-observation";
import {REISSUE_KIND,REISSUE_HISTORY_CAP,REISSUE_GRAPH_CAP,reviewReissue,linkGraphSafe,type ReissueCase} from "@/lib/tenders/reissue";
import {cancelledAwardEvidence} from "@/lib/tenders/result-watch";
import {createHash} from "node:crypto";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const valid=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const fields="id,title,reference,buyer,source,external_id,status,offer_deadline,source_url,procedure_url,published_at,updated_at,source_revision_published_at,value_pln,value_basis,value_kind,value_source_url,value_evidence,value_recorded_at,planned_value_pln,planned_value_plan_ref,planned_value_position,planned_value_items,planned_value_source_url,planned_value_evidence,planned_value_recorded_at,worksite_set,location_review_status";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function auth(req:Request,w:unknown,t:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!valid(w)||!valid(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,workspaceId:w,tenderId:t,user} as const;
}
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(canonical(v))??"null").digest("hex");
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams,a=await auth(req,p.get("workspaceId"),p.get("tenderId"),"read");if(!a.ok)return a.response;
 const {workspaceId,tenderId}=a,db=createServiceSupabaseClient();
 const c=await db.from("tender_cases").select("id,updated_at").eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(c.error)throw Error();if(!c.data)return reply({error:"Nie znaleziono sprawy."},404);
 const [incoming,outgoing]=await Promise.all([
  db.from("tender_events").select("id,detail,created_at").eq("workspace_id",workspaceId).eq("kind",REISSUE_KIND).eq("tender_id",tenderId).limit(2),
  db.from("tender_events").select("id,detail,created_at").eq("workspace_id",workspaceId).eq("kind",REISSUE_KIND).eq("detail->previous->>id",tenderId).order("created_at",{ascending:false}).limit(51)
 ]);
 if(incoming.error||outgoing.error)throw Error();
 const rows=[...(incoming.data??[]),...(outgoing.data??[]).slice(0,50)];
 const ids=[...new Set(rows.flatMap(r=>[r.detail?.previous?.id,r.detail?.current?.id]).filter(valid))];
 const versions=ids.length?await db.from("tender_cases").select(fields).eq("workspace_id",workspaceId).in("id",ids):{data:[],error:null};
 if(versions.error)throw Error();
 const map=new Map((versions.data??[]).map(r=>[r.id,r]));
 const priorIds=[...new Set(rows.map(r=>r.detail?.previous?.id).filter(valid))];
 const awards=priorIds.length?await db.from("tender_events").select("id,tender_id,kind,detail,created_at").eq("workspace_id",workspaceId).in("tender_id",priorIds).eq("kind","market_award_logged").limit(501):{data:[],error:null};
 if(awards.error)throw Error();
 const truncated=(awards.data??[]).length>500;
 return reply({rows:rows.map(r=>{
  const old=map.get(r.detail?.previous?.id),next=map.get(r.detail?.current?.id),history=(awards.data??[]).filter(e=>e.tender_id===old?.id);
  const cancellation=old&&!truncated&&history.length<=REISSUE_HISTORY_CAP?cancelledAwardEvidence(old as unknown as ReissueCase,history,new Date()):null;
  return {...r,stale:!old||!next||new Date(old.updated_at).toISOString()!==r.detail?.previous?.version||new Date(next.updated_at).toISOString()!==r.detail?.current?.version||!cancellation||cancellation.eventId!==r.detail?.cancellation?.eventId};
 }),partial:(outgoing.data??[]).length>50||truncated,hasPredecessor:(incoming.data??[]).length>0});
 }catch{return reply({error:"Nie udało się odczytać powiązań."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const cap=8000;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["workspaceId","tenderId","action","previousReference","currentReference","quote","sourceUrl","confirmed","digest"].includes(k)))throw Error();
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await auth(req,b.workspaceId,b.tenderId,"write");if(!a.ok)return a.response;
 if(!["review","save"].includes(String(b.action))||typeof b.previousReference!=="string"||b.previousReference.length>250||!b.previousReference.trim()||b.confirmed!==true)return reply({error:"Wymagany dokładny numer i potwierdzenie."},400);
 const {workspaceId,tenderId,user}=a,db=createServiceSupabaseClient();
 const c=await db.from("tender_cases").select(fields).eq("workspace_id",workspaceId).eq("id",tenderId).maybeSingle();
 if(c.error)throw Error();if(!c.data)return reply({error:"Nie znaleziono sprawy."},404);
 if(!c.data.buyer)return reply({error:"Brak zamawiającego."},409);
 const old=await db.from("tender_cases").select(fields).eq("workspace_id",workspaceId).eq("reference",b.previousReference).eq("buyer",c.data.buyer).limit(2);
 if(old.error)throw Error();if(old.data?.length!==1)return reply({error:"Brak jednego dokładnego wcześniejszego rekordu o tym samym zamawiającym."},409);
 const previous=old.data[0] as unknown as ReissueCase,current=c.data as unknown as ReissueCase;
 const history=(id:string)=>db.from("tender_events").select("id,tender_id,kind,detail,created_at").eq("workspace_id",workspaceId).eq("tender_id",id).in("kind",["market_opening_logged","market_award_logged"]).order("created_at",{ascending:false}).limit(REISSUE_HISTORY_CAP+1);
 const [h1,h2,graph]=await Promise.all([history(previous.id),history(current.id),db.from("tender_events").select("tender_id,detail").eq("workspace_id",workspaceId).eq("kind",REISSUE_KIND).limit(REISSUE_GRAPH_CAP+1)]);
 if(h1.error||h2.error||graph.error)throw Error();
 const review=reviewReissue(previous,current,h1.data??[],h2.data??[],b,new Date());
 if(!review||!linkGraphSafe(graph.data??[],previous.id,current.id))return reply({error:"Brak jednoznacznego unieważnienia, chronologii lub dowodu ponowienia; nie połączono spraw."},409);
 const hash=digest(review);
 if(b.action==="review")return reply({review,digest:hash});
 if(b.digest!==hash)return reply({error:"Dane zmieniły się od podglądu. Sprawdź ponownie."},409);
 const id=marketObservationId(workspaceId,tenderId,REISSUE_KIND,"predecessor");
 const saved=await db.from("tender_events").insert({id,workspace_id:workspaceId,tender_id:tenderId,actor_id:user.id,kind:REISSUE_KIND,detail:review});
 if(saved.error){
  if(saved.error.code!=="23505")throw Error();
  const ex=await db.from("tender_events").select("detail").eq("workspace_id",workspaceId).eq("tender_id",tenderId).eq("kind",REISSUE_KIND).eq("id",id).maybeSingle();
  if(ex.error)throw Error();if(digest(ex.data?.detail)!==hash)return reply({error:"Sprawa ma już zapisane powiązanie. Nie zmieniono historii."},409);
 }
 return reply({saved:true,duplicate:Boolean(saved.error)});
 }catch{return reply({error:"Nie udało się zapisać powiązania."},500);}}
