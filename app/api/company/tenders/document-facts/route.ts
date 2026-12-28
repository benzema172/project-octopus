import {NextResponse} from 'next/server';
import {getRequestUser} from '@/lib/auth';
import {getWorkspaceRoleForUser} from '@/lib/data/workspace';
import {hasDomainAccess} from '@/lib/authorization';
import {createServiceSupabaseClient} from '@/lib/supabase/service';
import {recognizeTenderFormal} from '@/lib/tenders/formal-agent';
import {recognizeTenderAmounts} from '@/lib/tenders/value-agent';
import {recognizeTenderDates} from '@/lib/tenders/date-agent';
import {recognizeTenderWorksite} from '@/lib/tenders/worksite-agent';
import {recognizeTenderScope} from '@/lib/tenders/scope-agent';
import {detectDocumentFacts,FACT_DOCUMENT_READ_LIMIT,type FactDocument} from '@/lib/tenders/document-required-facts';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export async function GET(request:Request){try{
 const p=new URL(request.url).searchParams,w=p.get('workspaceId')??'',id=p.get('tenderId')??'';if(!uuid.test(w)||!uuid.test(id)||p.getAll('workspaceId').length!==1||p.getAll('tenderId').length!==1)return reply({error:'Nieprawidłowy identyfikator.'},400);
 const user=await getRequestUser(request);if(!user)return reply({error:'Brak sesji.'},401);if(!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:'investments',level:'read',projectId:null}))return reply({error:'Brak dostępu.'},403);
 const db=createServiceSupabaseClient(),c=await db.from('tender_cases').select('id,work_location,latitude,longitude,location_accuracy_km,location_review_source,location_review_status,worksite_set,offer_deadline,questions_deadline,site_visit_at,value_pln,value_basis,value_kind,value_source_url,planned_value_pln,planned_value_plan_ref,planned_value_position,planned_value_source_url,planned_value_items').eq('workspace_id',w).eq('id',id).maybeSingle();if(c.error)throw c.error;if(!c.data)return reply({error:'Nie znaleziono sprawy.'},404);
 const docs=await db.from('tender_documents').select('id,title,version,created_at,source_url,content_excerpt',{count:'exact'}).eq('workspace_id',w).eq('tender_id',id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(FACT_DOCUMENT_READ_LIMIT);if(docs.error)throw docs.error;
 const records=(docs.data??[]) as unknown as FactDocument[];
 const facts=detectDocumentFacts(records,docs.count);
 let formal:ReturnType<typeof recognizeTenderFormal>|undefined,formalError:string|undefined;
 try{formal=recognizeTenderFormal(records,docs.count);}catch{formalError="Nie udało się potwierdzić odczytu warunków formalnych.";}
 let amounts:ReturnType<typeof recognizeTenderAmounts>|undefined,amountsError:string|undefined;
 let dates:ReturnType<typeof recognizeTenderDates>|undefined,datesError:string|undefined;
 let scope:ReturnType<typeof recognizeTenderScope>|undefined,scopeError:string|undefined,worksite:ReturnType<typeof recognizeTenderWorksite>|undefined,worksiteError:string|undefined;
 try{scope=recognizeTenderScope(records,docs.count);}catch{scopeError="Nie udało się potwierdzić odczytu zakresu.";}
 try{worksite=recognizeTenderWorksite(records,docs.count,c.data);}catch{worksiteError="Nie udało się potwierdzić odczytu miejsca robót.";}
 try{dates=recognizeTenderDates(records,docs.count,c.data);}catch{datesError="Nie udało się potwierdzić odczytu terminów.";}
 try{amounts=recognizeTenderAmounts(records,docs.count,c.data);}catch{amountsError="Nie udało się potwierdzić odczytu kwot.";}
 return reply({...facts,scope,scopeError,worksite,worksiteError,dates,datesError,amounts,amountsError,formal,formalError});
}catch{return reply({error:'Nie udało się odczytać dowodów z dokumentów.'},500);}}
