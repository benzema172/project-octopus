import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {parseFavoriteFilters,parseFavoriteState} from "../../../../../lib/tenders/saved-filters";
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
 const stored=await db.from("tender_favorite_filters").select("revision,filters").eq("workspace_id",workspaceId).eq("user_id",user.id).maybeSingle();
 if(stored.error)throw Error();
 const state=parseFavoriteState(stored.data??{revision:0,filters:[]});if(!state)throw Error();
 return reply({state});
 }catch{return reply({error:"Nie udało się odczytać ulubionych filtrów."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 if(Number(req.headers.get("content-length")||0)>24000)return reply({error:"Żądanie jest za duże."},413);
 let body:Record<string,unknown>;try{const raw=await req.text();if(raw.length>24000)return reply({error:"Żądanie jest za duże."},413);body=JSON.parse(raw);if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["workspaceId","revision","filters"].includes(k)))throw Error();}catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const auth=await authorize(req,body.workspaceId);if(!auth.ok)return auth.response;
 const filters=parseFavoriteFilters(body.filters);
 if(!filters||!Number.isInteger(body.revision)||Number(body.revision)<0||Number(body.revision)>=2147483647)return reply({error:"Nieprawidłowe zestawy filtrów."},400);
 const db=createServiceSupabaseClient();
 const saved=await db.rpc("save_tender_favorite_filters",{p_workspace:auth.workspaceId,p_user:auth.user.id,p_expected_revision:Number(body.revision),p_filters:filters});
 if(saved.error)throw Error();
 if(saved.data===null)return reply({error:"Filtry zmieniły się w innej sesji. Odśwież przed zapisaniem."},409);
 const state=parseFavoriteState(saved.data);if(!state)throw Error();
 return reply({state});
 }catch{return reply({error:"Nie udało się zapisać filtrów."},500);}}
