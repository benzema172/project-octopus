import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {questionDraftingAvailable,type TenderStatus} from "@/lib/tenders/policy";
import {RATE_PREVIEW_CASE_LIMIT,RATE_PREVIEW_RESULTS,findRatePreviews} from "@/lib/tenders/rate-preview";
import {RATE_TIMELINE_LIMIT,rateTimeline} from "@/lib/tenders/rate-timeline";
import {RATE_ARCHIVE_KIND,RATE_ARCHIVE_LIMIT,archiveMatches,readArchiveBatch} from "@/lib/tenders/rate-archive";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams,w=p.get("workspaceId"),t=p.get("tenderId"),label=p.get("label")?.trim(),unit=p.get("unit")?.trim(),rowId=p.get("rowId");
 const user=await getRequestUser(req);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 if(!w||!t||!uuid.test(w)||!uuid.test(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu."},403);
 if(!label||label.length<3||label.length>250||!unit||unit.length>24||(rowId!==null&&!/^[-a-zA-Z0-9_:]{1,128}$/.test(rowId))||[...p.keys()].some(k=>!["workspaceId","tenderId","label","unit","rowId"].includes(k)||p.getAll(k).length!==1))return reply({error:"Sprawdź opis i jednostkę."},400);
 const db=createServiceSupabaseClient(),current=await db.from("tender_cases").select("id,status,reference").eq("workspace_id",w).eq("id",t).maybeSingle();
 if(current.error)throw Error();if(!current.data)return reply({error:"Nie znaleziono sprawy."},404);
 if(!questionDraftingAvailable(current.data.status as TenderStatus))return reply({error:"Najpierw zatwierdź analizę szczegółową."},409);
 // Virtual catalogue from immutable latest revisions per distinct tender; no duplicate source table.
 // Filter the relation and parent by workspace; only the relevant snapshot's rows and hourly rate are read.
 const [result,archive]=await Promise.all([db.from("tender_cases").select("id,title,reference,revisions:tender_estimate_revisions!inner(revision,created_at,rows:snapshot->rows,labor_rate:snapshot->labor_rate)",{count:"exact"})
  .eq("workspace_id",w).eq("revisions.workspace_id",w).neq("id",t).order("updated_at",{ascending:false}).order("id",{ascending:false})
  .order("revision",{referencedTable:"revisions",ascending:false}).limit(1,{referencedTable:"revisions"}).limit(RATE_PREVIEW_CASE_LIMIT),db.from("tender_events").select("detail",{count:"exact"}).eq("workspace_id",w).eq("kind",RATE_ARCHIVE_KIND).is("tender_id",null).order("created_at",{ascending:false}).limit(RATE_ARCHIVE_LIMIT)]);
 if(result.error||result.count===null||archive.error||archive.count===null)throw Error();
 const view=findRatePreviews(result.data??[],label,unit,t);
 const batches=(archive.data??[]).flatMap(e=>{const b=readArchiveBatch(e.detail);return b?[b]:[];});
 const refs=new Set((result.data??[]).flatMap(c=>typeof c.reference==="string"?[c.reference]:[]));
 const archived=archiveMatches(batches,label,unit,current.data.reference??null,refs);
 const matches=[...view.matches,...archived.matches].sort((a,b)=>b.similarity.score-a.similarity.score||Date.parse(b.savedAt)-Date.parse(a.savedAt)).slice(0,RATE_PREVIEW_RESULTS);
 const asOf=new Date().toISOString();
 let timeline;
 if(rowId){
  // Read only this already authorized case, exact saved row, and bounded immutable revisions.
  const history=await db.from("tender_estimate_revisions").select("revision,created_at,rows:snapshot->rows,labor_rate:snapshot->labor_rate",{count:"exact"}).eq("workspace_id",w).eq("tender_id",t).order("revision",{ascending:false}).limit(RATE_TIMELINE_LIMIT);
  if(!history.error)timeline=rateTimeline(history.data??[],rowId,label,unit,history.count??null,new Date(asOf));
  else timeline={entries:[],revisionsRead:0,totalRevisions:null,partial:true,ignored:0};
 }
 return reply({...view,asOf,timeline,matches,matched:view.matched+archived.matched,totalCases:result.count,archiveSources:archived.checkedSources,archiveRows:archived.checkedRows,totalArchiveSources:archive.count,partial:result.count>RATE_PREVIEW_CASE_LIMIT||view.invalid>0||archive.count>RATE_ARCHIVE_LIMIT||batches.length!==(archive.data??[]).length});
 }catch{return reply({error:"Nie udało się odczytać historycznych pozycji."},500);}}
