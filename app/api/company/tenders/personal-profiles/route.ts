import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {parsePersonalProfiles,parsePersonalProfileState,personalProfileMatches,PROFILE_PREVIEW_LIMIT} from "@/lib/tenders/personal-profiles";
import {parseIndexQuery,indexRpcArgs,indexCursor} from "@/lib/tenders/tender-index";
import {capWagrowiecScope} from "@/lib/tenders/wagrowiec-source-scope";
import {defaults} from "@/lib/tenders/policy";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
async function authorize(req:Request,workspaceId:unknown){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(typeof workspaceId!=="string"||!uuid.test(workspaceId)||!await getWorkspaceRoleForUser(user,workspaceId)||!await hasDomainAccess({workspaceId,userId:user.id,domain:"investments",level:"read",projectId:null}))return {ok:false,response:reply({error:"Brak dostępu."},403)} as const;
 return {ok:true,user,workspaceId} as const;
}
export async function GET(req:Request){try{
 const params=new URL(req.url).searchParams;
 if(params.getAll("workspaceId").length!==1)return reply({error:"Nieprawidłowy zakres."},400);
 const auth=await authorize(req,params.get("workspaceId"));if(!auth.ok)return auth.response;
 const {user,workspaceId}=auth,db=createServiceSupabaseClient();
 const stored=await db.from("tender_personal_profiles").select("revision,profiles").eq("workspace_id",workspaceId).eq("user_id",user.id).maybeSingle();
 if(stored.error)throw Error();
 const state=parsePersonalProfileState(stored.data??{revision:0,profiles:[]});if(!state)throw Error();
 if(!state.profiles.length)return reply({state,preview:null});
 const settings=await db.from("tender_settings").select("center_lat,center_lon,radius_km").eq("workspace_id",workspaceId).maybeSingle();
 if(settings.error)throw Error();
 const geometry=capWagrowiecScope({...defaults,...settings.data});
 const now=new Date(),advanced=state.profiles.some(p=>p.rules&&(p.rules.groups.length>0||p.rules.excludeCpv.length>0));
 // Read one bounded shared set, never one query per profile. Index rows carry original CPV; map rows do not.
 const indexParams=new URLSearchParams({format:advanced?"index":"map",phase:"active",deadline:"open",location:"local",limit:String(advanced?100:PROFILE_PREVIEW_LIMIT),radius:String(geometry.radius_km)});
 let q=parseIndexQuery(indexParams,workspaceId,geometry,now),total:number|null=null;const rows:unknown[]=[];
 for(let page=0;page<(advanced?3:1);page++){
  const result=await db.rpc("read_tender_index",indexRpcArgs(q));if(result.error||!result.data||!Number.isSafeInteger(result.data.total)||result.data.total<0||!Array.isArray(result.data.tenders))throw Error();
  if(total!==null&&result.data.total!==total)throw Error();total=result.data.total;
  const more=result.data.tenders.length>q.limit,items=result.data.tenders.slice(0,q.limit);rows.push(...items.slice(0,PROFILE_PREVIEW_LIMIT-rows.length));
  if(!advanced||!more||rows.length===PROFILE_PREVIEW_LIMIT)break;
  const last=items.at(-1);if(!last||typeof last.id!=="string"||typeof last.created_at!=="string")throw Error();indexParams.set("cursor",indexCursor(q,last));q=parseIndexQuery(indexParams,workspaceId,geometry,now);
 }
 const matches=personalProfileMatches(state.profiles,rows,now);
 if(total===null||matches.checked>total)throw Error();
 return reply({state,preview:{...matches,total,radius:q.radius,asOf:q.asOf,truncated:matches.checked<total}});
 }catch{return reply({error:"Nie udało się odczytać profili lub podglądu."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 if(Number(req.headers.get("content-length")||0)>24000)return reply({error:"Żądanie jest za duże."},413);
 let body:Record<string,unknown>;try{const raw=await req.text();if(raw.length>24000)return reply({error:"Żądanie jest za duże."},413);body=JSON.parse(raw);if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["workspaceId","revision","profiles"].includes(k)))throw Error();}catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const auth=await authorize(req,body.workspaceId);if(!auth.ok)return auth.response;
 const profiles=parsePersonalProfiles(body.profiles);
 if(!profiles||!Number.isInteger(body.revision)||Number(body.revision)<0||Number(body.revision)>=2147483647)return reply({error:"Nieprawidłowe profile. Sprawdź nazwy, branże i słowa."},400);
 const db=createServiceSupabaseClient();
 const saved=await db.rpc("save_tender_personal_profiles",{p_workspace:auth.workspaceId,p_user:auth.user.id,p_expected_revision:Number(body.revision),p_profiles:profiles});
 if(saved.error)throw Error();
 if(saved.data===null)return reply({error:"Profile zmieniły się w innej sesji. Odśwież przed zapisaniem."},409);
 const state=parsePersonalProfileState(saved.data);if(!state)throw Error();
 return reply({state});
 }catch{return reply({error:"Nie udało się zapisać profili."},500);}}
