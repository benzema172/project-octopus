import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {COMPANY_EVIDENCE_BYTES,parseCompanyEvidence,parseCompanyEvidenceState} from "@/lib/tenders/company-evidence";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
async function authorize(req:Request,workspaceId:unknown){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(typeof workspaceId!=="string"||!uuid.test(workspaceId)||!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"admin",projectId:null}))return {ok:false,response:reply({error:"Wymagany firmowy dostęp administratora Przetargów."},403)} as const;
 return {ok:true,workspaceId,user} as const;
}
export async function GET(req:Request){try{
 const params=new URL(req.url).searchParams;
 if(params.getAll("workspaceId").length!==1)return reply({error:"Nieprawidłowy zakres."},400);
 const auth=await authorize(req,params.get("workspaceId"));if(!auth.ok)return auth.response;
 const db=createServiceSupabaseClient(),stored=await db.from("tender_company_evidence").select("revision,records").eq("workspace_id",auth.workspaceId).maybeSingle();
 if(stored.error)throw Error();
 const state=parseCompanyEvidenceState(stored.data??{revision:0,records:[]});if(!state)throw Error();
 return reply({state});
 }catch{return reply({error:"Nie udało się odczytać biblioteki dowodów."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 if(Number(req.headers.get("content-length")||0)>COMPANY_EVIDENCE_BYTES)return reply({error:"Żądanie jest za duże."},413);
 let body:Record<string,unknown>;try{
  const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);
  const dec=new TextDecoder();let size=0,raw="";
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>COMPANY_EVIDENCE_BYTES)return reply({error:"Żądanie jest za duże."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
  body=JSON.parse(raw);if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["workspaceId","revision","records"].includes(k)))throw Error();
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const auth=await authorize(req,body.workspaceId);if(!auth.ok)return auth.response;
 const records=parseCompanyEvidence(body.records);
 if(!records||!Number.isInteger(body.revision)||Number(body.revision)<0||Number(body.revision)>=2147483647)return reply({error:"Sprawdź dane, daty i unikalne numery dowodów."},400);
 const db=createServiceSupabaseClient();
 const saved=await db.rpc("save_tender_company_evidence",{p_workspace:auth.workspaceId,p_actor:auth.user.id,p_expected_revision:Number(body.revision),p_records:records});
 if(saved.error)throw Error();if(saved.data===null)return reply({error:"Biblioteka zmieniła się w innej sesji. Odśwież przed zapisaniem."},409);
 const state=parseCompanyEvidenceState(saved.data);if(!state)throw Error();return reply({state});
 }catch{return reply({error:"Nie udało się zapisać biblioteki dowodów."},500);}}
