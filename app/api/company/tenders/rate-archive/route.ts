import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {marketObservationId} from "@/lib/tenders/market-observation";
import {RATE_ARCHIVE_KIND,RATE_ARCHIVE_LIMIT,RATE_ARCHIVE_BYTES,archiveKey,parseArchiveFile,readArchiveBatch,type ArchiveBatch} from "@/lib/tenders/rate-archive";
import {createHash} from "node:crypto";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const summary=(b:ArchiveBatch)=>({caseTitle:b.caseTitle,reference:b.reference,estimateDate:b.estimateDate,sourceFile:b.sourceFile,sourceSheet:b.sourceSheet,priceBasis:b.priceBasis,rows:b.rows.length});
async function auth(req:Request,w:unknown,level:"read"|"admin"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(typeof w!=="string"||!uuid.test(w)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,workspaceId:w,user} as const;
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams,a=await auth(req,p.get("workspaceId"),"read");if(!a.ok)return a.response;
 const db=createServiceSupabaseClient(),r=await db.from("tender_events").select("detail",{count:"exact"}).eq("workspace_id",a.workspaceId).eq("kind",RATE_ARCHIVE_KIND).is("tender_id",null).order("created_at",{ascending:false}).limit(RATE_ARCHIVE_LIMIT);
 if(r.error||r.count===null)throw Error();
 const batches=(r.data??[]).flatMap(x=>{const b=readArchiveBatch(x.detail);return b?[b]:[];});
 return reply({sources:batches.map(summary),rows:batches.reduce((n,b)=>n+b.rows.length,0),totalSources:r.count,partial:r.count>RATE_ARCHIVE_LIMIT||batches.length!==(r.data??[]).length});
 }catch{return reply({error:"Nie udało się odczytać archiwum."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 if(Number(req.headers.get("content-length")||0)>RATE_ARCHIVE_BYTES)return reply({error:"Za duży plik."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>RATE_ARCHIVE_BYTES)return reply({error:"Za duży plik."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["workspaceId","file","confirmed"].includes(k)))throw Error();
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await auth(req,b.workspaceId,"admin");if(!a.ok)return a.response;
 const batches=parseArchiveFile(b.file);if(!batches||b.confirmed!==true)return reply({error:"Wymagana zgodność manifestu, kwot i jawna zgoda na firmowe archiwum."},400);
 const db=createServiceSupabaseClient(),w=a.workspaceId;
 const ids=batches.map(batch=>marketObservationId(w,w,RATE_ARCHIVE_KIND,archiveKey(batch)));
 const existing=await db.from("tender_events").select("id,detail",{count:"exact"}).eq("workspace_id",w).eq("kind",RATE_ARCHIVE_KIND).is("tender_id",null).limit(RATE_ARCHIVE_LIMIT+1);
 if(existing.error||existing.count===null)throw Error();
 const canonical=(x:unknown):unknown=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):x;
 const digest=(x:unknown)=>createHash("sha256").update(JSON.stringify(canonical(x))??"null").digest("hex");
 const pending=[];let duplicate=0;
 for(let i=0;i<batches.length;i++){const old=existing.data?.find(e=>e.id===ids[i]);if(old){const prior=readArchiveBatch(old.detail);if(!prior||digest(prior)!==digest(batches[i]))return reply({error:"Ten sam plik i arkusz mają inne dane. Nie zastępujemy archiwum."},409);duplicate++;}else pending.push({id:ids[i],workspace_id:w,tender_id:null,actor_id:a.user.id,kind:RATE_ARCHIVE_KIND,detail:batches[i]});}
 if(existing.count+pending.length>RATE_ARCHIVE_LIMIT)return reply({error:"Przekroczono limit 30 zapisanych arkuszy archiwum."},409);
 if(pending.length){const v=await db.from("tender_events").insert(pending);if(v.error){if(v.error.code==="23505")return reply({error:"Archiwum zmieniło się w innej sesji. Odśwież i powtórz."},409);throw Error();}}
 return reply({saved:pending.length,duplicate,rows:batches.reduce((n,b)=>n+b.rows.length,0)});
 }catch{return reply({error:"Nie udało się zapisać archiwum."},500);}}
