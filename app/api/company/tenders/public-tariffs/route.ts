import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {marketObservationId} from "@/lib/tenders/market-observation";
import {PUBLIC_TARIFF_KIND,PUBLIC_TARIFF_LIMIT,PUBLIC_TARIFF_BODY_BYTES,readPublicTariff,parseTariffBatch,tariffCatalog,tariffKey} from "@/lib/tenders/public-tariff-catalog";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
type Authorized={user:NonNullable<Awaited<ReturnType<typeof getRequestUser>>>;workspaceId:string};
async function auth(req:Request,w:unknown,write:boolean):Promise<{response:NextResponse}|Authorized>{
 const user=await getRequestUser(req);if(!user)return {response:reply({error:"Brak sesji."},401)} as const;
 if(typeof w!=="string"||!uuid.test(w))return {response:reply({error:"Nieprawidłowa firma."},400)} as const;
 const role=await getWorkspaceRoleForUser(user,w);
 if(!role||write&&!["owner","admin"].includes(role)||!await hasDomainAccess({workspaceId:w,userId:user.id,domain:"investments",level:write?"admin":"read",projectId:null}))return {response:reply({error:"Brak dostępu."},403)} as const;
 return {user,workspaceId:w} as const;
}
export async function GET(req:Request){try{
 const p=new URL(req.url).searchParams,a=await auth(req,p.get("workspaceId"),false);if("response" in a)return a.response;
 if([...p.keys()].some(k=>k!=="workspaceId"||p.getAll(k).length!==1))return reply({error:"Nieprawidłowe parametry."},400);
 const db=createServiceSupabaseClient(),s=await db.from("tender_events").select("detail",{count:"exact"}).eq("workspace_id",a.workspaceId).eq("kind",PUBLIC_TARIFF_KIND).is("tender_id",null).order("created_at",{ascending:false}).limit(PUBLIC_TARIFF_LIMIT);
 if(s.error||s.count===null)throw Error();
 const data=(s.data??[]).flatMap(e=>{const t=readPublicTariff(e.detail);return t?[t]:[]});
 return reply({groups:tariffCatalog(data,new Date().toISOString().slice(0,10)),records:data.length,total:s.count,partial:s.count>PUBLIC_TARIFF_LIMIT||data.length!==(s.data??[]).length});
}catch{return reply({error:"Nie udało się odczytać rejestru publicznych cen."},500);}}
export async function POST(req:Request){try{
 if(req.headers.get("sec-fetch-site")==="cross-site"||req.headers.get("origin")&&req.headers.get("origin")!==new URL(req.url).origin)return reply({error:"Żądanie spoza aplikacji."},403);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")??""))return reply({error:"Wymagany JSON."},415);
 if(Number(req.headers.get("content-length")||0)>PUBLIC_TARIFF_BODY_BYTES)return reply({error:"Za duży plik."},413);
 let b:Record<string,unknown>;try{const reader=req.body?.getReader();if(!reader)return reply({error:"Brak treści."},400);const dec=new TextDecoder();let size=0,raw="";try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>PUBLIC_TARIFF_BODY_BYTES)return reply({error:"Za duży plik."},413);raw+=dec.decode(value,{stream:true});}raw+=dec.decode();}finally{await reader.cancel().catch(()=>{});}
 b=JSON.parse(raw);if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["workspaceId","observations","confirmed"].includes(k)))throw Error();
 }catch{return reply({error:"Nieprawidłowy JSON."},400);}
 const a=await auth(req,b.workspaceId,true);if("response" in a)return a.response;
 const rates=parseTariffBatch(b.observations);if(!rates||b.confirmed!==true)return reply({error:"Wymagane kompletne dane i potwierdzenie odczytu oficjalnego źródła."},400);
 const db=createServiceSupabaseClient(),w=a.workspaceId,ids=rates.map(x=>marketObservationId(w,w,PUBLIC_TARIFF_KIND,tariffKey(x)));
 const existing=await db.from("tender_events").select("id,detail",{count:"exact"}).eq("workspace_id",w).eq("kind",PUBLIC_TARIFF_KIND).is("tender_id",null).limit(PUBLIC_TARIFF_LIMIT);
 if(existing.error||existing.count===null)throw Error();
 if(existing.count>PUBLIC_TARIFF_LIMIT)return reply({error:"Rejestr powyżej limitu odczytu; zapisy wstrzymane do weryfikacji."},409);
 const pending=[];let duplicate=0;
 for(let i=0;i<rates.length;i++){const rate=rates[i],prior=existing.data?.find(e=>e.id===ids[i]);if(prior){const p=readPublicTariff(prior.detail);if(!p||JSON.stringify({...p,checkedDate:rate.checkedDate})!==JSON.stringify(rate))return reply({error:"Sprzeczny zapis tej samej wersji; zachowujemy historię bez nadpisania."},409);duplicate++;}else pending.push({id:ids[i],workspace_id:w,tender_id:null,actor_id:a.user.id,kind:PUBLIC_TARIFF_KIND,detail:rate});}
 if(existing.count+pending.length>PUBLIC_TARIFF_LIMIT)return reply({error:"Przekroczono limit rejestru."},409);
 if(pending.length){const v=await db.from("tender_events").insert(pending);if(v.error){if(v.error.code==="23505")return reply({error:"Rejestr zmienił się w innej sesji. Odśwież i powtórz."},409);throw Error();}}
 return reply({saved:pending.length,duplicate});
}catch{return reply({error:"Nie udało się zapisać rejestru publicznych cen."},500);}}
