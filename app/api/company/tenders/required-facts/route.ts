import {NextResponse} from 'next/server';
import {getRequestUser} from '@/lib/auth';
import {getWorkspaceRoleForUser} from '@/lib/data/workspace';
import {hasDomainAccess} from '@/lib/authorization';
import {createServiceSupabaseClient} from '@/lib/supabase/service';
import {readRequiredPlanEvidence} from "@/lib/tenders/required-plan-loader";
import {REQUIRED_FACT_FIELDS,REQUIRED_FACT_LIMIT,summarizeRequiredFacts,type RequiredFactCase} from '@/lib/tenders/required-facts';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:Request){try{
 const q=new URL(request.url).searchParams,workspaceId=q.get('workspaceId');
 if(!workspaceId||!uuid.test(workspaceId)||q.getAll('workspaceId').length!==1)return reply({error:'Nieprawidłowa firma.'},400);
 const user=await getRequestUser(request);if(!user)return reply({error:'Brak sesji.'},401);
 if(!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:'investments',level:'read',projectId:null}))return reply({error:'Brak dostępu.'},403);
 const db=createServiceSupabaseClient();
 const result=await db.from('tender_cases').select(REQUIRED_FACT_FIELDS,{count:'exact'}).eq('workspace_id',workspaceId).order('offer_deadline',{ascending:true,nullsFirst:true}).order('id',{ascending:true}).limit(REQUIRED_FACT_LIMIT);
 if(result.error)throw result.error;
 const cases=(result.data??[]) as unknown as RequiredFactCase[];
 let planReadError=false;
 const plans=await readRequiredPlanEvidence(db,workspaceId,cases).catch(()=>{planReadError=true;return new Map();});
 return reply({...summarizeRequiredFacts(cases,result.count,plans),planReadError});
}catch{return reply({error:'Nie udało się potwierdzić kompletności rejestru.'},500);}}
