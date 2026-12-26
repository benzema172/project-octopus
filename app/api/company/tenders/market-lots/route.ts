import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {MARKET_LOT_KEY,LOT_HISTORY_LIMIT,LOT_LIMIT,safeLotUrl,lotCaseRef,readLotBook,appendLotRecord,withdrawLotRecord,lotViews,type LotCase,type LotDoc} from "../../../../../lib/tenders/market-lots";
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fields="id,reference,external_id,source_url,procedure_url,published_at,offer_deadline,source_revision_published_at,updated_at";
type Db=ReturnType<typeof createServiceSupabaseClient>;
async function authorize(req:Request,w:unknown,t:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!id(w)||!id(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,w,t,user} as const;
}
async function context(db:Db,w:string,t:string,write:boolean){
 const q=await db.from("tender_cases").select(fields+(write?",formal_checklist":",book:formal_checklist->market_lot_book")).eq("workspace_id",w).eq("id",t).maybeSingle();
 if(q.error)throw Error();if(!q.data)return null;
 const c=q.data as unknown as LotCase&{updated_at:string;formal_checklist?:unknown;book?:unknown};
 const book=readLotBook(write?(obj(c.formal_checklist)?c.formal_checklist[MARKET_LOT_KEY]:undefined):c.book);if(!book)return {invalid:true,c} as const;
 const d=await db.from("tender_documents").select("id,title,version,source_url,content_excerpt",{count:"exact"}).eq("workspace_id",w).eq("tender_id",t).order("id",{ascending:true}).limit(75);
 if(d.error)throw Error();const docsComplete=d.count===(d.data??[]).length,docs=docsComplete?(d.data??[]) as LotDoc[]:[];
 const after=await db.from("tender_cases").select("id,updated_at").eq("workspace_id",w).eq("id",t).maybeSingle();
 if(after.error)throw Error();if(!after.data||after.data.updated_at!==c.updated_at)return {invalid:true,c} as const;
 return {invalid:false,c,book,docs,docsComplete} as const;
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;if(p.getAll("workspaceId").length!==1||p.getAll("tenderId").length!==1)return reply({error:"Nieprawidłowy zakres."},400);
 const a=await authorize(req,p.get("workspaceId"),p.get("tenderId"),"read");if(!a.ok)return a.response;
 const ctx=await context(createServiceSupabaseClient(),a.w,a.t,false);if(!ctx)return reply({error:"Nie znaleziono sprawy."},404);if(ctx.invalid)return reply({error:"Historia części jest niepełna lub karta się zmieniła."},409);
 const {c,book,docs,docsComplete}=ctx;
 const records=book.records.map(({recordedBy,...r})=>{void recordedBy;return r;});
 const clean=(r:typeof book.records[number]|null)=>r?records.find(x=>x.id===r.id)??null:null;
 const views=lotViews(book,c,docs).map(v=>({...v,definition:clean(v.definition),opening:clean(v.opening),result:clean(v.result)}));
 return reply({caseVersion:c.updated_at,caseRef:lotCaseRef(c),sourceUrls:[...new Set([safeLotUrl(c.procedure_url),safeLotUrl(c.source_url)].filter(Boolean))],documents:docs.filter(d=>safeLotUrl(d.source_url)&&d.content_excerpt&&!docs.some(x=>x.title===d.title&&x.id!==d.id&&x.version>=d.version)).map(({id,title,version,source_url})=>({id,title,version,source_url})),docsComplete,views,records,withdrawals:book.withdrawals.map(({recordedBy,...r})=>{void recordedBy;return r;}),lotLimit:LOT_LIMIT,historyLimit:LOT_HISTORY_LIMIT});
 }catch{return reply({error:"Nie udało się odczytać wyników części."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const cap=40000;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 const x=JSON.parse(raw);if(!obj(x)||Object.keys(x).length!==4||Object.keys(x).some(k=>!["workspaceId","tenderId","caseVersion","review"].includes(k)))throw Error();b=x;
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await authorize(req,b.workspaceId,b.tenderId,"write");if(!a.ok)return a.response;
 const db=createServiceSupabaseClient(),ctx=await context(db,a.w,a.t,true);if(!ctx)return reply({error:"Nie znaleziono sprawy."},404);if(ctx.invalid||b.caseVersion!==ctx.c.updated_at)return reply({error:"Karta zmieniła się. Odśwież."},409);
 const at=new Date().toISOString(),next=obj(b.review)&&Object.keys(b.review).length===3&&b.review.action==="withdraw"?withdrawLotRecord(ctx.book,b.review.target,b.review.reason,randomUUID(),a.user.id,at):appendLotRecord(ctx.book,b.review,ctx.c,ctx.docs,randomUUID(),a.user.id,at);if(!next)return reply({error:"Nie potwierdzono dokładnej części, publikacji, danych lub prawidłowej kolejności wersji. Sprawdź dowód."},409);
 const r=await db.from("tender_cases").update({formal_checklist:{...(obj(ctx.c.formal_checklist)?ctx.c.formal_checklist:{}),[MARKET_LOT_KEY]:next}}).eq("workspace_id",a.w).eq("id",a.t).eq("updated_at",ctx.c.updated_at).select("id,updated_at").maybeSingle();
 if(r.error)throw Error();if(!r.data)return reply({error:"Karta zmieniła się równocześnie. Odśwież."},409);return reply({saved:true,caseVersion:r.data.updated_at},201);
 }catch{return reply({error:"Nie udało się zapisać wyniku części."},500);}}
