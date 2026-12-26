import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {DISCUSSION_PAGE,discussionFields,parseDiscussion,parseDiscussionCursor,projectDiscussion} from "@/lib/tenders/discussions";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
async function auth(req:Request,w:unknown,level:"read"|"write"){
 const user=await getRequestUser(req);if(!user)return {ok:false,response:reply({error:"Brak aktywnej sesji."},401)} as const;
 if(!uuid(w)||!await getWorkspaceRoleForUser(user,w)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level,projectId:null}))return {ok:false,response:reply({error:"Brak dostępu do Przetargów."},403)} as const;
 return {ok:true,w,user} as const;
}
type Db=ReturnType<typeof createServiceSupabaseClient>;
async function foundCase(db:Db,w:string,t:string){
 const r=await db.from("tender_cases").select("id").eq("workspace_id",w).eq("id",t).maybeSingle();
 if(r.error)throw Error();return Boolean(r.data);
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams;
 if([...p.keys()].some(k=>!["workspaceId","tenderId","view","at","id"].includes(k)||p.getAll(k).length!==1))return reply({error:"Nieprawidłowy zakres."},400);
 const a=await auth(req,p.get("workspaceId"),"read");if(!a.ok)return a.response;
 const mode=p.get("view"),t=p.get("tenderId"),cursor=p.has("at")||p.has("id")?parseDiscussionCursor(p.get("at"),p.get("id")):null;
 if(!["team","private","mentions"].includes(mode??"")||mode==="mentions"&&t!==null||mode!=="mentions"&&!uuid(t)||((p.has("at")||p.has("id"))&&!cursor))return reply({error:"Nieprawidłowy zakres."},400);
 const db=createServiceSupabaseClient(),scope=mode==="private"?a.user.id:"team";
 if(mode!=="mentions"&&!await foundCase(db,a.w,t!))return reply({error:"Nie znaleziono sprawy."},404);
 let q=db.from("tender_discussions").select(discussionFields).eq("workspace_id",a.w).eq("scope_key",scope);
 if(mode==="mentions")q=q.contains("mentions",[a.user.id]);else q=q.eq("tender_id",t!);
 if(cursor)q=q.or(`created_at.lt.${cursor.at},and(created_at.eq.${cursor.at},id.lt.${cursor.id})`);
 const r=await q.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(DISCUSSION_PAGE+1);
 if(r.error)throw Error();const raw=r.data??[],items=raw.slice(0,DISCUSSION_PAGE).map(x=>projectDiscussion(x,a.user.id,scope));
 if(items.some(x=>!x)||items.some(x=>mode==="mentions"?!x?.mentioned:x?.tenderId!==t))throw Error();
 const last=items.at(-1),next=raw.length>DISCUSSION_PAGE&&last?{at:last.at,id:last.id}:null;
 if(mode==="mentions"&&items.length){
  const ids=[...new Set(items.flatMap(x=>x?[x.tenderId]:[]))];
  const cases=await db.from("tender_cases").select("id,title").eq("workspace_id",a.w).in("id",ids).limit(ids.length);
  if(cases.error)throw Error();const names=new Map((cases.data??[]).map(x=>[x.id,x.title]));
  if(ids.some(id=>!names.has(id)))throw Error();
  return reply({items:items.map(x=>({...x,tenderTitle:names.get(x!.tenderId)})),next});
 }
 return reply({items,next});
}catch{return reply({error:"Nie udało się odczytać uzgodnień."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 let body:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);
  const dec=new TextDecoder();let size=0,s="";try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16000)return reply({error:"Żądanie jest za duże."},413);s+=dec.decode(value,{stream:true});}s+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
  body=JSON.parse(s);if(!body||typeof body!=="object"||Array.isArray(body))throw Error();
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await auth(req,body.workspaceId,body.action==="ack"?"read":"write");if(!a.ok)return a.response;
 const db=createServiceSupabaseClient();
 if(body.action==="ack"){
  if(Object.keys(body).some(k=>!["workspaceId","action","id"].includes(k))||!uuid(body.id))return reply({error:"Nieprawidłowa wzmianka."},400);
  const r=await db.rpc("ack_tender_discussion",{p_workspace:a.w,p_id:body.id,p_actor:a.user.id});if(r.error)throw Error();
  return r.data===true?reply({ok:true}):reply({error:"Nie znaleziono Twojej wzmianki."},404);
 }
 if(body.action!=="add"||Object.keys(body).some(k=>!["workspaceId","action","tenderId","entry"].includes(k))||!uuid(body.tenderId))return reply({error:"Nieprawidłowa operacja."},400);
 const input=parseDiscussion(body.entry,a.user.id);if(!input)return reply({error:"Sprawdź treść, zakres i wzmianki."},400);
 if(!await foundCase(db,a.w,body.tenderId))return reply({error:"Nie znaleziono sprawy."},404);
 const scope=input.visibility==="private"?a.user.id:"team";
 if(input.parentId){
  const r=await db.from("tender_discussions").select("id,parent_id").eq("workspace_id",a.w).eq("tender_id",body.tenderId).eq("scope_key",scope).eq("id",input.parentId).maybeSingle();
  if(r.error)throw Error();if(!r.data||r.data.parent_id!==null)return reply({error:"Wybierz początek wątku w tym samym zakresie."},409);
 }
 if(input.mentions.length){
  const result=await db.from("workspace_members").select("user_id,role").eq("workspace_id",a.w).in("user_id",input.mentions).limit(input.mentions.length);
  if(result.error)throw Error();for(const id of input.mentions){const member=(result.data??[]).find(m=>m.user_id===id);
   if(!member||!["owner","admin","member"].includes(member.role)||!await hasDomainAccess({workspaceId:a.w,userId:id,domain:"investments",level:"write",projectId:null}))return reply({error:"Wzmianka dotyczy osoby bez aktualnych uprawnień."},403);}
 }
 const row={id:input.id,workspace_id:a.w,tender_id:body.tenderId,scope_key:scope,author_id:a.user.id,parent_id:input.parentId,kind:input.kind,body:input.body,mentions:input.mentions};
 const saved=await db.from("tender_discussions").insert(row).select(discussionFields).single();
 if(saved.error?.code==="23505"){
  const old=await db.from("tender_discussions").select(discussionFields).eq("workspace_id",a.w).eq("tender_id",body.tenderId).eq("scope_key",scope).eq("author_id",a.user.id).eq("id",input.id).maybeSingle();
  if(old.error)throw Error();const x=projectDiscussion(old.data,a.user.id,scope);
  if(!x||x.body!==row.body||x.kind!==row.kind||x.parentId!==row.parent_id||JSON.stringify([...x.mentions].sort())!==JSON.stringify(row.mentions))return reply({error:"Identyfikator zajęty. Odśwież wątek."},409);
  return reply({item:x});
 }
 if(saved.error)throw Error();const item=projectDiscussion(saved.data,a.user.id,scope);if(!item)throw Error();
 return reply({item},201);
}catch{return reply({error:"Nie udało się zapisać uzgodnienia."},500);}}
