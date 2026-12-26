import {createHash,randomBytes} from "node:crypto";
import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {publicId,publicObject,publicSelection} from "../../../../../lib/tenders/public-access";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store, private","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}});
async function auth(req:Request,w:unknown){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak sesji."},401)} as const;
 if(!publicId(w)||!["admin","owner"].includes(await getWorkspaceRoleForUser(user,w)??""))return {ok:false,response:reply({error:"Tylko właściciel lub administrator firmy."},403)} as const;
 return {ok:true,user,w} as const;
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if(p.getAll("workspaceId").length!==1||[...p.keys()].some(k=>k!=="workspaceId"))return reply({error:"Nieprawidłowy zakres."},400);
 const a=await auth(req,p.get("workspaceId"));if(!a.ok)return a.response;
 const {data,error}=await createServiceSupabaseClient().rpc("tender_public_candidates",{p_workspace:a.w,p_actor:a.user.id});
 if(error)return reply({error:"Nie można odczytać rejestru."},503);
 if(!data)return reply({error:"Brak uprawnień."},403);
 return reply(data);
 }catch{return reply({error:"Nie można odczytać rejestru."},503);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 const cap=16384;if(Number(req.headers.get("content-length")||0)>cap)return reply({error:"Za duże żądanie."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>cap)return reply({error:"Za duże żądanie."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}const x=JSON.parse(raw);if(!publicObject(x))throw Error();b=x;}catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await auth(req,b.workspaceId);if(!a.ok)return a.response;
 const db=createServiceSupabaseClient();
 if(b.action==="revoke"&&Object.keys(b).sort().join(",")==="action,id,workspaceId"&&publicId(b.id)){
  const {data,error}=await db.rpc("revoke_tender_public_token",{p_workspace:a.w,p_actor:a.user.id,p_id:b.id});
  if(error)return reply({error:"Nie udało się odwołać dostępu."},503);return data===true?reply({revoked:true}):reply({error:"Brak dostępu lub tokenu."},403);
 }
 if(b.action!=="issue"||Object.keys(b).sort().join(",")!=="action,confirmed,hours,selection,workspaceId"||b.confirmed!==true||typeof b.hours!=="number"||![1,4,24].includes(b.hours))return reply({error:"Wybierz zakres, czas i potwierdź udostępnienie."},400);
 const selection=publicSelection(b.selection);if(!selection)return reply({error:"Nieprawidłowe wybrane rekordy."},400);
 const token="tlp_"+randomBytes(32).toString("base64url");
 const {data,error}=await db.rpc("issue_tender_public_token",{p_workspace:a.w,p_actor:a.user.id,p_hash:createHash("sha256").update(token).digest("hex"),p_selection:selection,p_hours:b.hours});
 if(error)return reply({error:"Nie udało się wydać tokenu. Odśwież rejestr przed ponowieniem."},503);
 if(!publicObject(data)||!publicId(data.id)||typeof data.expiresAt!=="string")return reply({error:"Rekord zmienił się, brak uprawnień lub osiągnięto limit tokenów."},409);
 return reply({token,id:data.id,expiresAt:data.expiresAt},201);
 }catch{return reply({error:"Operacja niedostępna. Odśwież rejestr."},503);}}
