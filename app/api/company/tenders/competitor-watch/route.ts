import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {organizationRegistry,ORGANIZATION_CASE_LIMIT} from "../../../../../lib/tenders/organization-register";
import {MARKET_HISTORY_LIMIT} from "../../../../../lib/tenders/market-chronology";
import {marketObservationId} from "../../../../../lib/tenders/market-observation";
import {COMPETITOR_WATCH_KIND,WATCH_EVENT_LIMIT,readWatchHistory,eligibleWatchGroups,watchCandidateCases,buildCompetitorAlerts,nextWatchAction,type WatchState} from "../../../../../lib/tenders/competitor-watch";
import type {CompetitorInput} from "../../../../../lib/tenders/competitor-profile";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
type Db=ReturnType<typeof createServiceSupabaseClient>;
type RegistryRow={id:string;title:string;updated_at:string;book:unknown};
async function authorize(req:Request,w:unknown){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(typeof w!=="string"||!uuid.test(w)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level:"read",projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 // Personal preferences are not shared case writes; never accept an actor ID from the client.
 return {ok:true,w,actor:user.id} as const;
}
const stateId=(w:string,actor:string,revision:number)=>marketObservationId(w,actor,COMPETITOR_WATCH_KIND,String(revision));
async function getState(db:Db,w:string,actor:string){
 const r=await db.from("tender_events").select("id,detail",{count:"exact"}).eq("workspace_id",w).eq("actor_id",actor).eq("kind",COMPETITOR_WATCH_KIND).is("tender_id",null).order("created_at",{ascending:true}).order("id",{ascending:true}).limit(WATCH_EVENT_LIMIT+1);
 if(r.error)throw Error();const rows=r.data??[];
 if(r.count!==rows.length||rows.length>WATCH_EVENT_LIMIT||rows.some(e=>!obj(e.detail)||!Number.isSafeInteger(e.detail.revision)||e.id!==stateId(w,actor,Number(e.detail.revision))))return null;
 return readWatchHistory(rows);
}
async function getRegistry(db:Db,w:string){
 const r=await db.from("tender_cases").select("id,title,updated_at,book:formal_checklist->organization_book",{count:"exact"}).eq("workspace_id",w).not("formal_checklist->organization_book","is",null).order("id",{ascending:true}).limit(ORGANIZATION_CASE_LIMIT+1);
 if(r.error)throw Error();const rows=(r.data??[]) as unknown as RegistryRow[];
 return {rows,reg:organizationRegistry(rows,r.count!==rows.length)};
}
async function getAlerts(db:Db,w:string,state:WatchState,registry:Awaited<ReturnType<typeof getRegistry>>,at:string){
 const plan=watchCandidateCases(registry.reg,state),records:CompetitorInput[]=[];
 for(let i=0;i<plan.ids.length;i+=4){
  const batch=await Promise.all(plan.ids.slice(i,i+4).map(async id=>{
   const row=await db.from("tender_cases").select("id,title,buyer,source_url,procedure_url,published_at,updated_at,source,external_id,source_revision_published_at,offer_deadline,original_cpv_codes,work_location,latitude,longitude,location_accuracy_km,location_review_status,location_review_source,worksite_set").eq("workspace_id",w).eq("id",id).maybeSingle();
   if(row.error)throw Error();if(!row.data||row.data.updated_at!==registry.rows.find(r=>r.id===id)?.updated_at)return null;
   const read=(kind:string)=>db.from("tender_events").select("id,detail,created_at").eq("workspace_id",w).eq("tender_id",id).eq("kind",kind).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(MARKET_HISTORY_LIMIT+1);
   const [opening,awards]=await Promise.all([read("market_opening_logged"),read("market_award_logged")]);if(opening.error||awards.error)throw Error();
   const after=await db.from("tender_cases").select("id,updated_at").eq("workspace_id",w).eq("id",id).maybeSingle();
   if(after.error)throw Error();if(!after.data||after.data.updated_at!==row.data.updated_at)return null;
   return {case:row.data,opening:opening.data??[],awards:awards.data??[],originals:[]} as CompetitorInput;
  }));
  records.push(...batch.filter((x):x is CompetitorInput=>x!==null));
 }
 return buildCompetitorAlerts(registry.reg,state,records,at);
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if(p.getAll("workspaceId").length!==1||p.getAll("catalog").length>1||p.getAll("q").length>1||(p.get("q")?.length??0)>100||p.get("catalog")!==null&&p.get("catalog")!=="1")return reply({error:"Nieprawidłowy zakres."},400);
 const a=await authorize(req,p.get("workspaceId"));if(!a.ok)return a.response;
 const db=createServiceSupabaseClient(),state=await getState(db,a.w,a.actor);
 if(!state)return reply({error:"Historia obserwacji wymaga sprawdzenia; nie zmieniono danych."},409);
 const at=new Date().toISOString();
 const registry=state.watches.length||p.get("catalog")==="1"?await getRegistry(db,a.w):{rows:[],reg:organizationRegistry([],false)};
 const result=await getAlerts(db,a.w,state,registry,at);
 const all=eligibleWatchGroups(registry.reg),query=(p.get("q")??"").trim().toLocaleLowerCase("pl-PL"),matching=p.get("catalog")==="1"?all.filter(g=>([...g.names,g.nip,g.regon].join(" ")).toLocaleLowerCase("pl-PL").includes(query)):[],active=all.filter(g=>state.watches.some(w=>w.key===g.key));
 const groups=[...new Map([...active,...matching.slice(0,80)].map(g=>[g.key,{...g,names:g.names.slice(0,4)}])).values()];
 return reply({revision:state.revision,watches:state.watches,acknowledgedCount:state.acknowledged.length,groups,catalogCount:matching.length,catalogPartial:registry.reg.partial||matching.length>80,limit:WATCH_EVENT_LIMIT,...result});
 }catch{return reply({error:"Nie udało się odczytać alertów konkurentów."},500);}}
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
 const registry=change.action==="unfollow"?{rows:[],reg:organizationRegistry([],false)}:await getRegistry(db,a.w);
 const first=new Date().toISOString(),alerts=change.action==="ack"?(await getAlerts(db,a.w,state,registry,first)).alerts:[];
 const at=new Date().toISOString(),next=nextWatchAction(state,registry.reg,change,alerts,at);
 if(!next)return reply({error:"Brak aktualnego dowodu, obserwacji lub wolnego miejsca w historii."},409);
 const eventId=stateId(a.w,a.actor,next.revision),saved=await db.from("tender_events").insert({id:eventId,workspace_id:a.w,tender_id:null,actor_id:a.actor,kind:COMPETITOR_WATCH_KIND,detail:next});
 if(saved.error?.code==="23505")return reply({error:"Lista zmieniła się równocześnie. Odśwież."},409);
 if(saved.error)throw Error();
 return reply({saved:true,revision:next.revision},201);
 }catch{return reply({error:"Nie udało się zapisać osobistej obserwacji."},500);}}
