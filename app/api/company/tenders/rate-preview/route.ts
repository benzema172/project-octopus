import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {questionDraftingAvailable,type TenderStatus} from "@/lib/tenders/policy";
import {RATE_PREVIEW_CASE_LIMIT,findRatePreviews} from "@/lib/tenders/rate-preview";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams,w=p.get("workspaceId"),t=p.get("tenderId"),label=p.get("label")?.trim(),unit=p.get("unit")?.trim();
 const user=await getRequestUser(req);if(!user)return reply({error:"Brak aktywnej sesji."},401);
 if(!w||!t||!uuid.test(w)||!uuid.test(t)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu."},403);
 if(!label||label.length<3||label.length>250||!unit||unit.length>24||[...p.keys()].some(k=>!["workspaceId","tenderId","label","unit"].includes(k)||p.getAll(k).length!==1))return reply({error:"Sprawdź opis i jednostkę."},400);
 const db=createServiceSupabaseClient(),current=await db.from("tender_cases").select("id,status").eq("workspace_id",w).eq("id",t).maybeSingle();
 if(current.error)throw Error();if(!current.data)return reply({error:"Nie znaleziono sprawy."},404);
 if(!questionDraftingAvailable(current.data.status as TenderStatus))return reply({error:"Najpierw zatwierdź analizę szczegółową."},409);
 // Virtual catalogue from immutable latest revisions per distinct tender; no duplicate source table.
 // Filter the relation and parent by workspace; only the relevant snapshot's rows and hourly rate are read.
 const result=await db.from("tender_cases").select("id,title,revisions:tender_estimate_revisions!inner(revision,created_at,rows:snapshot->rows,labor_rate:snapshot->labor_rate)",{count:"exact"})
  .eq("workspace_id",w).eq("revisions.workspace_id",w).neq("id",t).order("updated_at",{ascending:false}).order("id",{ascending:false})
  .order("revision",{referencedTable:"revisions",ascending:false}).limit(1,{referencedTable:"revisions"}).limit(RATE_PREVIEW_CASE_LIMIT);
 if(result.error||result.count===null)throw Error();
 const view=findRatePreviews(result.data??[],label,unit,t);
 return reply({...view,totalCases:result.count,partial:result.count>RATE_PREVIEW_CASE_LIMIT||view.invalid>0});
 }catch{return reply({error:"Nie udało się odczytać historycznych pozycji."},500);}}
