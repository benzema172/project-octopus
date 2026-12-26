import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {FUNNEL_KEY,FUNNEL_CASE_LIMIT,FUNNEL_EVENT_LIMIT,cohortBoundary,funnelCase,funnelReport,appendFunnelRecord,type FunnelCase,type FunnelContext,type FunnelEvent,type FunnelRevision} from "../../../../../lib/tenders/bid-funnel";
import {readLotBook,type LotDoc} from "../../../../../lib/tenders/market-lots";
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fields="id,title,buyer,reference,external_id,source,source_url,procedure_url,published_at,offer_deadline,source_revision_published_at,status,created_at,updated_at";
const projected=fields+",book:formal_checklist->bid_funnel_book,lots:formal_checklist->market_lot_book,organizations:formal_checklist->organization_book,offer:formal_checklist->offer_record";
type Db=ReturnType<typeof createServiceSupabaseClient>;
async function authorize(req:Request,w:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!id(w)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,w,user} as const;
}
async function contexts(db:Db,w:string,cases:FunnelCase[]){
 if(!cases.length)return [];
 const ids=cases.map(c=>c.id),kinds=["case_changed","source_added","market_opening_logged","market_award_logged"];
 // Query each kind independently so a noisy transition history cannot hide award evidence.
 const [eventResults,rev]=await Promise.all([Promise.all(kinds.map(kind=>db.from("tender_events").select(kind==="case_changed"?"id,tender_id,kind,created_at,from_status:detail->>from,to_status:detail->>to":kind==="source_added"?"id,tender_id,kind,created_at,notice_external_id:detail->>notice_external_id,source_url:detail->>source_url,notice_published_at:detail->>notice_published_at,lots:detail->original_formal_evidence->>lots":"id,tender_id,kind,detail,created_at",{count:"exact"}).eq("workspace_id",w).in("tender_id",ids).eq("kind",kind).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(FUNNEL_EVENT_LIMIT))),db.from("tender_estimate_revisions").select("tender_id,revision,created_at",{count:"exact"}).eq("workspace_id",w).in("tender_id",ids).order("created_at",{ascending:false}).limit(FUNNEL_EVENT_LIMIT)]);
 if(rev.error||eventResults.some(r=>r.error))throw Error();
 const events=eventResults.flatMap(r=>(r.data??[]).map(raw=>{const x=raw as unknown as FunnelEvent&{from_status?:string;to_status?:string;notice_external_id?:string;source_url?:string;notice_published_at?:string;lots?:string};return x.kind==="case_changed"?{...x,detail:{from:x.from_status,to:x.to_status}}:x.kind==="source_added"?{...x,detail:{notice_external_id:x.notice_external_id,source_url:x.source_url,notice_published_at:x.notice_published_at,original_formal_evidence:{lots:x.lots}}}:x;})),revisions=(rev.data??[]) as FunnelRevision[],eventsComplete=eventResults.every(r=>r.count===(r.data??[]).length),revisionsComplete=rev.count===revisions.length;
 const requiringDocs=cases.filter(c=>{const b=readLotBook(obj(c.formal_checklist)?c.formal_checklist.market_lot_book:c.lots);return !!b&&b.records.some(r=>r.value.evidence.documentId!==null);}).map(c=>c.id);
 const docsResult=requiringDocs.length?await db.from("tender_documents").select("id,tender_id,title,version,source_url,content_excerpt",{count:"exact"}).eq("workspace_id",w).in("tender_id",requiringDocs).order("id",{ascending:true}).limit(FUNNEL_EVENT_LIMIT):{data:[],count:0,error:null};
 if(docsResult.error)throw Error();const docs=(docsResult.data??[]) as (LotDoc&{tender_id:string})[],docComplete=docsResult.count===docs.length;
 const after=await db.from("tender_cases").select("id,updated_at").eq("workspace_id",w).in("id",ids).limit(FUNNEL_CASE_LIMIT);if(after.error)throw Error();
 return cases.flatMap(c=>{const fresh=after.data?.find(x=>x.id===c.id);if(!fresh||fresh.updated_at!==c.updated_at)return [];return [{case:c,events:events.filter(e=>e.tender_id===c.id),revisions:revisions.filter(r=>r.tender_id===c.id),docs:docComplete?docs.filter(d=>d.tender_id===c.id):[],eventsComplete,revisionsComplete,docsComplete:!requiringDocs.includes(c.id)||docComplete}] as FunnelContext[];});
}
async function one(db:Db,w:string,t:string,write:boolean){const q=await db.from("tender_cases").select(write?fields+",formal_checklist":projected).eq("workspace_id",w).eq("id",t).maybeSingle();if(q.error)throw Error();if(!q.data)return null;return (await contexts(db,w,[q.data as unknown as FunnelCase]))[0]??null;}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;if(p.getAll("workspaceId").length!==1||p.getAll("tenderId").length>1||p.getAll("from").length>1||p.getAll("until").length>1)return reply({error:"Nieprawidłowy zakres."},400);const a=await authorize(req,p.get("workspaceId"),"read");if(!a.ok)return a.response;
 const db=createServiceSupabaseClient(),t=p.get("tenderId"),at=new Date().toISOString();
 if(t!==null){if(!id(t))return reply({error:"Nieprawidłowa sprawa."},400);const c=await one(db,a.w,t,false);return c?reply({case:funnelCase(c,at)}):reply({error:"Karta nie istnieje lub zmieniła się. Odśwież."},409);}
 const start=p.get("from"),end=p.get("until"),from=start?cohortBoundary(start):null,until=end?cohortBoundary(end):null;
 if(!from||!until||Date.parse(until)<=Date.parse(from)||Date.parse(until)-Date.parse(from)>367*86400000||Date.parse(from)>Date.parse(at))return reply({error:"Wybierz okres do 366 dni (koniec wyłączny)."},400);
 const rows=await db.from("tender_cases").select(projected,{count:"exact"}).eq("workspace_id",a.w).gte("created_at",from).lt("created_at",until).lte("created_at",at).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(FUNNEL_CASE_LIMIT);
 if(rows.error)throw Error();const ctx=await contexts(db,a.w,(rows.data??[]) as unknown as FunnelCase[]);return reply({report:funnelReport(ctx,rows.count,at),from:start,until:end});
 }catch{return reply({error:"Nie udało się odczytać lejka ofert."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);const cap=8192;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}const x=JSON.parse(raw);if(!obj(x)||Object.keys(x).length!==4||Object.keys(x).some(k=>!["workspaceId","tenderId","caseVersion","review"].includes(k)))throw Error();b=x;}catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await authorize(req,b.workspaceId,"write");if(!a.ok)return a.response;if(!id(b.tenderId))return reply({error:"Nieprawidłowa sprawa."},400);const db=createServiceSupabaseClient(),ctx=await one(db,a.w,b.tenderId,true);
 if(!ctx||ctx.case.updated_at!==b.caseVersion)return reply({error:"Karta zmieniła się. Odśwież."},409);
 const next=appendFunnelRecord(ctx,b.review,randomUUID(),a.user.id,new Date().toISOString());if(!next)return reply({error:"Brak potwierdzonego zakresu, prawidłowej daty, dowodu, powodu lub miejsca w historii."},409);
 const r=await db.from("tender_cases").update({formal_checklist:{...(obj(ctx.case.formal_checklist)?ctx.case.formal_checklist:{}),[FUNNEL_KEY]:next}}).eq("workspace_id",a.w).eq("id",b.tenderId).eq("updated_at",ctx.case.updated_at).select("id,updated_at").maybeSingle();
 if(r.error)throw Error();if(!r.data)return reply({error:"Karta zmieniła się równocześnie. Odśwież."},409);return reply({saved:true,caseVersion:r.data.updated_at},201);
 }catch{return reply({error:"Nie udało się zapisać decyzji."},500);}}
