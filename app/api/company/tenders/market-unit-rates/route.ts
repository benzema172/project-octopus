import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {MARKET_HISTORY_LIMIT} from "../../../../../lib/tenders/market-chronology";
import {MARKET_RATE_KEY,MARKET_RATE_CASE_LIMIT,MARKET_RATE_COMPARE_LIMIT,readMarketRateBook,activeMarketRates,marketRateAnchors,rateCurrent,appendMarketRate,revokeMarketRate,comparableRateKey,compareUnitRates,rateCaseRef,type MarketRateCase,type MarketRateDoc,type RateSample} from "../../../../../lib/tenders/market-unit-rates";
import {RATE_ARCHIVE_KIND,RATE_ARCHIVE_LIMIT,readArchiveBatch,archiveMatches} from "../../../../../lib/tenders/rate-archive";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isId=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
type Db=ReturnType<typeof createServiceSupabaseClient>;
const fields="id,title,reference,external_id,buyer,source_url,procedure_url,published_at,offer_deadline,source_revision_published_at,updated_at,formal_checklist";
const publicFields="id,title,reference,external_id,buyer,source_url,procedure_url,published_at,offer_deadline,source_revision_published_at,updated_at,book:formal_checklist->market_unit_rate_book";
async function authorize(req:Request,w:unknown,t:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!isId(w)||!isId(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,w,t,user} as const;
}
async function readContext(db:Db,w:string,t:string,at:string,write=false,documents=true){
 const row=await db.from("tender_cases").select(write?fields:publicFields).eq("workspace_id",w).eq("id",t).maybeSingle();
 if(row.error)throw Error();if(!row.data)return null;
 const c=row.data as unknown as MarketRateCase&{updated_at:string;formal_checklist?:unknown;book?:unknown};
 const b=readMarketRateBook(write?obj(c.formal_checklist)?c.formal_checklist[MARKET_RATE_KEY]:undefined:c.book);if(!b)return {c,invalid:true} as const;
 const read=(kind:string)=>db.from("tender_events").select("id,detail,created_at").eq("workspace_id",w).eq("tender_id",t).eq("kind",kind).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(MARKET_HISTORY_LIMIT+1);
 const [o,a,d]=await Promise.all([read("market_opening_logged"),read("market_award_logged"),documents||activeMarketRates(b).some(x=>x.rate.evidence.documentId!==null)?db.from("tender_documents").select("id,title,version,source_url,content_excerpt",{count:"exact"}).eq("workspace_id",w).eq("tender_id",t).order("id",{ascending:true}).limit(75):Promise.resolve({data:[],count:0,error:null})]);
 if(o.error||a.error||d.error)throw Error();
 const docsComplete=d.count===(d.data??[]).length,docs=docsComplete?(d.data??[]) as MarketRateDoc[]:[];
 const anchors=marketRateAnchors(c,o.data??[],a.data??[],at);
 const after=await db.from("tender_cases").select("id,updated_at").eq("workspace_id",w).eq("id",t).maybeSingle();
 if(after.error)throw Error();if(!after.data||after.data.updated_at!==c.updated_at)return {c,invalid:true} as const;
 return {c,book:b,docs,docsComplete,anchors,invalid:false} as const;
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if(p.getAll("workspaceId").length!==1||p.getAll("tenderId").length!==1||p.getAll("compare").length>1||p.get("compare")!==null&&!isId(p.get("compare")))return reply({error:"Nieprawidłowy zakres."},400);
 const a=await authorize(req,p.get("workspaceId"),p.get("tenderId"),"read");if(!a.ok)return a.response;
 const {w,t}=a,db=createServiceSupabaseClient(),at=new Date().toISOString(),ctx=await readContext(db,w,t,at);
 if(!ctx)return reply({error:"Nie znaleziono sprawy."},404);if(ctx.invalid)return reply({error:"Niepełna lub zmieniona historia cen. Odśwież."},409);
 const {c,book,anchors,docs,docsComplete}=ctx,active=activeMarketRates(book),rows=active.map(({recordedBy,...r})=>{void recordedBy;return {...r,current:rateCurrent(r.rate,c,anchors,docs)};});
 const selected=p.get("compare");
 if(selected){
  const target=active.find(x=>x.id===selected);if(!target||!rateCurrent(target.rate,c,anchors,docs))return reply({error:"Wybierz aktualny, potwierdzony wpis."},409);
  const targetKey=comparableRateKey(target.rate);
  const [list,archive]=await Promise.all([db.from("tender_cases").select("id,updated_at,book:formal_checklist->market_unit_rate_book",{count:"exact"}).eq("workspace_id",w).not("formal_checklist->market_unit_rate_book","is",null).order("id",{ascending:true}).limit(MARKET_RATE_CASE_LIMIT+1),db.from("tender_events").select("detail",{count:"exact"}).eq("workspace_id",w).eq("kind",RATE_ARCHIVE_KIND).is("tender_id",null).limit(RATE_ARCHIVE_LIMIT)]);
  if(list.error||archive.error)throw Error();
  const candidates=list.data??[];let partial=list.count!==candidates.length||candidates.length>MARKET_RATE_CASE_LIMIT;
  const matchingCases:{id:string;updated_at:string}[]=[];
  for(const raw of candidates.slice(0,MARKET_RATE_CASE_LIMIT)){
   const r=raw as unknown as {id:string;updated_at:string;book:unknown};
   const b=readMarketRateBook(r.book);if(!b){partial=true;continue;}
   if(targetKey!==null&&activeMarketRates(b).some(x=>comparableRateKey(x.rate)===targetKey))matchingCases.push(r);
  }
  if(matchingCases.length>MARKET_RATE_COMPARE_LIMIT)partial=true;
  const samples:RateSample[]=[];let stale=0,checked=0;
  for(let i=0;i<Math.min(matchingCases.length,MARKET_RATE_COMPARE_LIMIT);i+=4){
   const batch=matchingCases.slice(0,MARKET_RATE_COMPARE_LIMIT).slice(i,i+4);
   const contexts=await Promise.all(batch.map(r=>r.id===t?Promise.resolve(ctx):readContext(db,w,r.id,at,false,false)));
   for(const [j,x] of contexts.entries()){
    if(!x||x.invalid||x.c.updated_at!==batch[j].updated_at){partial=true;continue;}checked++;
    for(const record of activeMarketRates(x.book).filter(r=>comparableRateKey(r.rate)===targetKey)){
     if(!rateCurrent(record.rate,x.c,x.anchors,x.docs)){stale++;continue;}
     samples.push({caseId:x.c.id,title:x.c.title,record});
    }
   }
  }
  const b=(archive.data??[]).flatMap(e=>{const x=readArchiveBatch(e.detail);return x?[x]:[];});
  const old=archiveMatches(b,target.rate.label,target.rate.unit,null,new Set());
  const comp=compareUnitRates(target.rate,samples,partial);
  return reply({comparison:{...comp,rows:comp.rows.map(({record,...s})=>{const {recordedBy,...r}=record;void recordedBy;return {...s,record:r};}),target:selected,checkedCases:checked,totalCases:matchingCases.length,stale,knownBasis:targetKey!==null,asOf:at},historical:{...old,partial:archive.count!==(archive.data??[]).length||b.length!==(archive.data??[]).length}});
 }
 return reply({caseVersion:c.updated_at,caseRef:rateCaseRef(c),anchors,documents:docs.filter(d=>d.source_url&&d.content_excerpt&&!docs.some(x=>x.title===d.title&&x.id!==d.id&&x.version>=d.version)).map(({id,title,version,source_url})=>({id,title,version,source_url})),docsComplete,rows,history:book.events.length,revoked:book.events.filter(x=>x.kind==="revoke").length,limit:80});
 }catch{return reply({error:"Nie udało się odczytać benchmarku jednostkowego."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const cap=12000;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 const x=JSON.parse(raw);if(!obj(x)||Object.keys(x).length!==5||Object.keys(x).some(k=>!["workspaceId","tenderId","caseVersion","action","review"].includes(k)))throw Error();b=x;
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await authorize(req,b.workspaceId,b.tenderId,"write");if(!a.ok)return a.response;
 const {w,t,user}=a,db=createServiceSupabaseClient(),at=new Date().toISOString(),ctx=await readContext(db,w,t,at,true);
 if(!ctx)return reply({error:"Nie znaleziono sprawy."},404);if(ctx.invalid||b.caseVersion!==ctx.c.updated_at)return reply({error:"Karta zmieniła się. Odśwież."},409);
 const next=b.action==="bind"?appendMarketRate(ctx.book,b.review,ctx.c,ctx.anchors,ctx.docs,randomUUID(),user.id,at):b.action==="revoke"&&obj(b.review)&&Object.keys(b.review).length===2&&isId(b.review.id)&&typeof b.review.reason==="string"?revokeMarketRate(ctx.book,b.review.id,b.review.reason.trim(),randomUUID(),user.id,at):null;
 if(!next)return reply({error:"Nie potwierdzono dokładnej pozycji, źródła, ilości/ceny, podstawy VAT lub wpis jest powtórzony. Sprawdź dowód."},409);
 const r=await db.from("tender_cases").update({formal_checklist:{...(obj(ctx.c.formal_checklist)?ctx.c.formal_checklist:{}),[MARKET_RATE_KEY]:next}}).eq("workspace_id",w).eq("id",t).eq("updated_at",ctx.c.updated_at).select("id,updated_at").maybeSingle();
 if(r.error)throw Error();if(!r.data)return reply({error:"Karta zmieniła się równocześnie. Odśwież."},409);
 return reply({saved:true,caseVersion:r.data.updated_at},201);
 }catch{return reply({error:"Nie udało się zapisać benchmarku jednostkowego."},500);}}
