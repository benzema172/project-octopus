import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {marketObservationId} from "../../../../../lib/tenders/market-observation";
import {BUYER_WATCH_KIND,BUYER_EVENT_LIMIT,BUYER_CASE_LIMIT,readBuyerWatchHistory,buyerEvidence,buyerAlerts,nextBuyerAction,type BuyerCase,type BuyerSourceEvent} from "../../../../../lib/tenders/buyer-watch";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
type Db=ReturnType<typeof createServiceSupabaseClient>;
async function authorize(req:Request,w:unknown){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(typeof w!=="string"||!uuid.test(w)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level:"read",projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 // Personal preferences are not shared case writes; never accept an actor ID from the client.
 return {ok:true,w,actor:user.id} as const;
}
const stateId=(w:string,actor:string,revision:number)=>marketObservationId(w,actor,BUYER_WATCH_KIND,String(revision));
async function getState(db:Db,w:string,actor:string){
 const r=await db.from("tender_events").select("id,detail",{count:"exact"}).eq("workspace_id",w).eq("actor_id",actor).eq("kind",BUYER_WATCH_KIND).is("tender_id",null).order("created_at",{ascending:true}).order("id",{ascending:true}).limit(BUYER_EVENT_LIMIT+1);
 if(r.error)throw Error();const rows=r.data??[];
 if(r.count!==rows.length||rows.length>BUYER_EVENT_LIMIT||rows.some(e=>!obj(e.detail)||!Number.isSafeInteger(e.detail.revision)||e.id!==stateId(w,actor,Number(e.detail.revision))))return null;
 return readBuyerWatchHistory(rows);
}
async function loadEvidence(db:Db,w:string){
 const r=await db.from("tender_cases").select("id,title,buyer,source,source_url,external_id,published_at,updated_at,revision_key,source_revision_published_at,offer_deadline,status,original_cpv_codes,work_location,latitude,longitude,location_accuracy_km,location_review_status,location_review_source,worksite_set,book:formal_checklist->organization_book",{count:"exact"}).eq("workspace_id",w).order("published_at",{ascending:false,nullsFirst:false}).order("id",{ascending:true}).limit(BUYER_CASE_LIMIT+1);
 if(r.error)throw Error();const rows=(r.data??[]) as unknown as BuyerCase[];let partial=r.count!==rows.length||rows.length>BUYER_CASE_LIMIT;const cases:BuyerCase[]=[],events:BuyerSourceEvent[]=[];
 for(let i=0;i<Math.min(rows.length,BUYER_CASE_LIMIT);i+=40){const batch=rows.slice(i,Math.min(i+40,BUYER_CASE_LIMIT)),ids=batch.map(c=>c.id);
  const e=await db.from("tender_events").select("id,tender_id,kind,detail,actor_id,created_at",{count:"exact"}).eq("workspace_id",w).in("tender_id",ids).in("kind",["source_added","source_change","market_award_logged"]).order("created_at",{ascending:true}).order("id",{ascending:true}).limit(601);
  if(e.error)throw Error();if(e.count!==(e.data??[]).length||(e.data??[]).length>600){partial=true;continue;}
  const after=await db.from("tender_cases").select("id,updated_at",{count:"exact"}).eq("workspace_id",w).in("id",ids).limit(41);if(after.error)throw Error();
  if(after.count!==(after.data??[]).length||after.count!==batch.length){partial=true;continue;}
  const stable=batch.filter(c=>after.data?.some(a=>a.id===c.id&&a.updated_at===c.updated_at));if(stable.length!==batch.length)partial=true;const accepted=new Set(stable.map(c=>c.id));cases.push(...stable);events.push(...((e.data??[]) as BuyerSourceEvent[]).filter(e=>accepted.has(e.tender_id)));
 }
 const evidence=buyerEvidence(cases,events,partial);const verified=new Set(evidence.records.map(r=>r.case.id));
 return {...evidence,unverified:cases.filter(c=>!verified.has(c.id)&&c.buyer).map(c=>({caseId:c.id,name:c.buyer!,title:c.title}))};
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if(p.getAll("workspaceId").length!==1||p.getAll("catalog").length>1||p.getAll("q").length>1||(p.get("q")?.length??0)>100||p.get("catalog")!==null&&p.get("catalog")!=="1")return reply({error:"Nieprawidłowy zakres."},400);
 const a=await authorize(req,p.get("workspaceId"));if(!a.ok)return a.response;
 const db=createServiceSupabaseClient(),state=await getState(db,a.w,a.actor);
 if(!state)return reply({error:"Historia obserwacji wymaga sprawdzenia; nie zmieniono danych."},409);
 const at=new Date().toISOString();
 const evidence=state.watches.length||p.get("catalog")==="1"?await loadEvidence(db,a.w):{...buyerEvidence([],[],false),unverified:[]};
 const result=buyerAlerts(state,evidence,at),query=(p.get("q")??"").trim().toLocaleLowerCase("pl-PL"),matching=p.get("catalog")==="1"?evidence.groups.filter(g=>(g.name+" "+g.key).toLocaleLowerCase("pl-PL").includes(query)):[];
 const unknown=p.get("catalog")==="1"?evidence.unverified.filter(g=>(g.name+" "+g.title).toLocaleLowerCase("pl-PL").includes(query)):[];
 return reply({revision:state.revision,watches:state.watches,acknowledgedCount:state.acknowledged.length,groups:matching.slice(0,80),catalogCount:matching.length,catalogPartial:evidence.partial||matching.length>80||unknown.length>15,unknownCount:evidence.unknown,unverified:unknown.slice(0,15),limit:BUYER_EVENT_LIMIT,...result});
 }catch{return reply({error:"Nie udało się odczytać obserwacji zamawiających."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const cap=4096;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 const x=JSON.parse(raw);if(!obj(x)||Object.keys(x).length!==3||Object.keys(x).some(k=>!["workspaceId","revision","change"].includes(k))||!obj(x.change))throw Error();b=x;
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await authorize(req,b.workspaceId);if(!a.ok)return a.response;
 const db=createServiceSupabaseClient(),state=await getState(db,a.w,a.actor);
 if(!state||b.revision!==state.revision)return reply({error:"Lista zmieniła się. Odśwież przed zapisem."},409);
 const change=b.change as Record<string,unknown>;
 const evidence=change.action==="unfollow"?buyerEvidence([],[],false):await loadEvidence(db,a.w);
 const first=new Date().toISOString(),alerts=change.action==="ack"?buyerAlerts(state,evidence,first).alerts:[];
 const at=new Date().toISOString(),next=nextBuyerAction(state,evidence.groups,change,alerts,at);
 if(!next)return reply({error:"Brak aktualnego dowodu, obserwacji lub wolnego miejsca w historii."},409);
 const eventId=stateId(a.w,a.actor,next.revision),saved=await db.from("tender_events").insert({id:eventId,workspace_id:a.w,tender_id:null,actor_id:a.actor,kind:BUYER_WATCH_KIND,detail:next});
 if(saved.error?.code==="23505")return reply({error:"Lista zmieniła się równocześnie. Odśwież."},409);
 if(saved.error)throw Error();
 return reply({saved:true,revision:next.revision},201);
 }catch{return reply({error:"Nie udało się zapisać osobistej obserwacji."},500);}}
