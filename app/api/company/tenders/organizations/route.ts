import {NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {ORGANIZATION_KEY,ORGANIZATION_CASE_LIMIT,readOrganizationBook,organizationCandidates,organizationCandidateKey,activeOrganizationLinks,appendOrganizationLink,revokeOrganizationLink,organizationRegistry,type OrganizationCase,type OrganizationObservation} from "../../../../../lib/tenders/organization-register";
import {COMPETITOR_CASE_LIMIT,competitorCaseIds,competitorProfile,type CompetitorInput} from "../../../../../lib/tenders/competitor-profile";
import {MARKET_HISTORY_LIMIT} from "../../../../../lib/tenders/market-chronology";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validId=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fields="id,title,buyer,source_url,procedure_url,published_at,updated_at,formal_checklist";
const readFields="id,title,buyer,source_url,procedure_url,published_at,updated_at,book:formal_checklist->organization_book";
type Db=ReturnType<typeof createServiceSupabaseClient>;
async function authorize(req:Request,w:unknown,t:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!validId(w)||!validId(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,user,w,t} as const;
}
async function candidatesFor(db:Db,w:string,t:string,c:OrganizationCase){
 const read=(kind:string)=>db.from("tender_events").select("id,detail,created_at").eq("workspace_id",w).eq("tender_id",t).eq("kind",kind).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(MARKET_HISTORY_LIMIT+1);
 const [o,a]=await Promise.all([read("market_opening_logged"),read("market_award_logged")]);if(o.error||a.error)throw Error();
 return organizationCandidates(c,(o.data??[]) as OrganizationObservation[],(a.data??[]) as OrganizationObservation[]);
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if(p.getAll("workspaceId").length!==1||p.getAll("tenderId").length!==1||p.getAll("profile").length>1||(p.get("profile")?.length??0)>160)return reply({error:"Nieprawidłowy zakres."},400);
 const auth=await authorize(req,p.get("workspaceId"),p.get("tenderId"),"read");if(!auth.ok)return auth.response;
 const {w,t}=auth,db=createServiceSupabaseClient(),c=await db.from("tender_cases").select(readFields).eq("workspace_id",w).eq("id",t).maybeSingle();
 if(c.error)throw Error();if(!c.data)return reply({error:"Nie znaleziono sprawy."},404);
 const book=readOrganizationBook(c.data.book===null||c.data.book===undefined?{}:{[ORGANIZATION_KEY]:c.data.book});if(!book)return reply({error:"Historia organizacji wymaga naprawy. Nie zmieniono danych."},409);
 const profile=p.get("profile");
 const list=await db.from("tender_cases").select("id,title,updated_at,book:formal_checklist->organization_book",{count:"exact"}).eq("workspace_id",w).not("formal_checklist->organization_book","is",null).order("id",{ascending:true}).limit(ORGANIZATION_CASE_LIMIT+1);
 if(list.error)throw Error();
 const rows=(list.data??[]) as unknown as {id:string;title:string;updated_at:string;book:unknown}[];
 const registry=organizationRegistry(rows,list.count===null||list.count!==rows.length);
 if(profile!==null){
  const g=registry.groups.find(g=>g.key===profile);
  if(!g||g.conflict)return reply({error:"Brak jednoznacznego powiązania organizacji."},409);
  const ids=competitorCaseIds(g).slice(0,COMPETITOR_CASE_LIMIT),inputs:CompetitorInput[]=[];
  // Bounded exact case reads; never look up names or call external sources.
  for(let i=0;i<ids.length;i+=4){
   const batch=await Promise.all(ids.slice(i,i+4).map(async id=>{
    const row=await db.from("tender_cases").select("id,title,buyer,source_url,procedure_url,published_at,updated_at,source,external_id,source_revision_published_at,offer_deadline,original_cpv_codes,work_location,latitude,longitude,location_accuracy_km,location_review_status,location_review_source,worksite_set").eq("workspace_id",w).eq("id",id).maybeSingle();
    if(row.error)throw Error();if(!row.data||row.data.updated_at!==rows.find(r=>r.id===id)?.updated_at)return null;
    const read=(kind:string,limit:number)=>db.from("tender_events").select("id,detail,created_at").eq("workspace_id",w).eq("tender_id",id).eq("kind",kind).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(limit);
    const [opening,awards,originals]=await Promise.all([read("market_opening_logged",MARKET_HISTORY_LIMIT+1),read("market_award_logged",MARKET_HISTORY_LIMIT+1),read("source_added",2)]);
    if(opening.error||awards.error||originals.error)throw Error();
    const after=await db.from("tender_cases").select("id,updated_at").eq("workspace_id",w).eq("id",id).maybeSingle();
    if(after.error)throw Error();if(!after.data||after.data.updated_at!==row.data.updated_at)return null;
    return {case:row.data,opening:opening.data??[],awards:awards.data??[],originals:originals.data??[]} as CompetitorInput;
   }));
   inputs.push(...batch.filter((x):x is CompetitorInput=>x!==null));
  }
  return reply({profile:competitorProfile(registry,profile,inputs,new Date().toISOString())});
 }
 const {candidates,issues}=await candidatesFor(db,w,t,c.data as OrganizationCase);
 const active=activeOrganizationLinks(book),keys=new Set(candidates.map(organizationCandidateKey));
 // Actor IDs aren't needed in the user-facing projection. Other cases only
 // show their immutable reviewed evidence, not a claim of current source status.
 return reply({caseVersion:c.data.updated_at,candidates,issues,history:book.events.map(({recordedBy,...e})=>{void recordedBy;return e;}),active:active.map(l=>({id:l.id,key:organizationCandidateKey(l.candidate),current:keys.has(organizationCandidateKey(l.candidate))})),
  registry:{partial:registry.partial,invalidCount:registry.invalid.length,memberCount:registry.memberCount,groups:registry.groups.map(g=>({...g,members:g.members.map(m=>({caseId:m.caseId,title:m.title,role:m.link.candidate.role,observedName:m.link.candidate.name,registeredName:m.link.identity.name,sourceUrl:m.link.identity.sourceUrl,sourceDay:m.link.identity.sourceDay,linkId:m.link.id,caseCurrent:m.caseId===t?keys.has(organizationCandidateKey(m.link.candidate)):null}))}))}});
 }catch{return reply({error:"Nie udało się odczytać kartoteki organizacji."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const cap=8192;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 const x=JSON.parse(raw);if(!obj(x)||Object.keys(x).length!==5||Object.keys(x).some(k=>!["workspaceId","tenderId","caseVersion","action","review"].includes(k)))throw Error();b=x;
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const auth=await authorize(req,b.workspaceId,b.tenderId,"write");if(!auth.ok)return auth.response;
 const {w,t,user}=auth,db=createServiceSupabaseClient(),c=await db.from("tender_cases").select(fields).eq("workspace_id",w).eq("id",t).maybeSingle();
 if(c.error)throw Error();if(!c.data)return reply({error:"Nie znaleziono sprawy."},404);
 if(typeof b.caseVersion!=="string"||b.caseVersion!==c.data.updated_at)return reply({error:"Karta zmieniła się. Odśwież przed zapisem."},409);
 const book=readOrganizationBook(c.data.formal_checklist);if(!book)return reply({error:"Nieprawidłowa historia organizacji."},409);
 const now=new Date(),at=now.toISOString(),parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now),today=["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value).join("-");
 let next;
 if(b.action==="bind"){
  const {candidates}=await candidatesFor(db,w,t,c.data as OrganizationCase);
  next=appendOrganizationLink(book,b.review,candidates,randomUUID(),user.id,at,today);
 }else if(b.action==="revoke"&&obj(b.review)&&Object.keys(b.review).length===2&&validId(b.review.id)&&typeof b.review.reason==="string")next=revokeOrganizationLink(book,b.review.id,b.review.reason,randomUUID(),user.id,at);
 if(!next)return reply({error:"Brak jednoznacznego źródła, poprawnego identyfikatora, potwierdzenia, wolnego miejsca lub aktywnego powiązania. Nie zmieniono zapisu."},409);
 const updated=await db.from("tender_cases").update({formal_checklist:{...(obj(c.data.formal_checklist)?c.data.formal_checklist:{}),[ORGANIZATION_KEY]:next}}).eq("workspace_id",w).eq("id",t).eq("updated_at",c.data.updated_at).select("id,updated_at").maybeSingle();
 if(updated.error)throw Error();if(!updated.data)return reply({error:"Karta zmieniła się równocześnie. Odśwież."},409);
 return reply({saved:true,caseVersion:updated.data.updated_at},201);
 }catch{return reply({error:"Nie udało się zapisać kartoteki organizacji."},500);}}
