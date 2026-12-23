import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {importPlanRadar} from "@/lib/tenders/plan-radar";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
function result(row:{revision?:number;observations?:unknown[];updated_at?:string}|null){return {revision:row?.revision??0,observations:row?.observations??[],updatedAt:row?.updated_at??null};}
async function auth(req:Request,level:"read"|"write"){const u=await getRequestUser(req);if(!u)return reply({error:"Brak aktywnej sesji."},401);const url=new URL(req.url),workspaceId=url.searchParams.get("workspaceId")??"";if(!uuid.test(workspaceId)||!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level,projectId:null}))return reply({error:"Brak dostępu do planów tej firmy."},403);return {workspaceId,userId:u.id};}
export async function GET(req:Request){try{const a=await auth(req,"read");if(a instanceof Response)return a;const {data,error}=await createServiceSupabaseClient().from("tender_plan_watch").select("revision,observations,updated_at").eq("workspace_id",a.workspaceId).maybeSingle();return error?reply({error:"Nie udało się odczytać portfela planów."},500):reply(result(data));}catch{return reply({error:"Nie udało się odczytać portfela planów."},500);}}
export async function POST(req:Request){try{const origin=req.headers.get("origin");if(origin&&origin!==new URL(req.url).origin)return reply({error:"Niedozwolone źródło żądania."},403);if(req.headers.get("content-type")!=="application/json")return reply({error:"Oczekiwano JSON."},415);const a=await auth(req,"write");if(a instanceof Response)return a;
 const reader=req.body?.getReader();if(!reader)return reply({error:"Brak danych."},400);const chunks:Uint8Array[]=[];let total=0;try{for(;;){const r=await reader.read();if(r.done)break;total+=r.value.length;if(total>256000){await reader.cancel();return reply({error:"Limit importu."},413);}chunks.push(r.value);}}finally{reader.releaseLock();}
 const b=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(!b||!Number.isInteger(b.revision)||b.revision<0||typeof b.ref!=="string"||b.ref.length>50||typeof b.publicationDate!=="string"||typeof b.planYear!=="number"||typeof b.rows!=="string"||b.verified!==true)return reply({error:"Potwierdź dokładną wersję oficjalnego planu."},400);
 const parsed=importPlanRadar({ref:b.ref,planYear:b.planYear,publicationDate:b.publicationDate,rows:b.rows,verified:true});if(parsed.errors.length)return reply({error:parsed.errors.join(" ")},400);
 const {data,error}=await createServiceSupabaseClient().rpc("save_tender_plan_watch",{p_workspace:a.workspaceId,p_actor:a.userId,p_revision:b.revision,p_incoming:parsed.records});
 if(error)return reply({error:"Nie zapisano: sprzeczne dane lub limit historii. Odczytaj portfel i sprawdź źródło."},409);
 if(!data)return reply({error:"Portfel uległ zmianie. Odczytaj ponownie przed zapisem."},409);
 return reply(result(data));
 }catch{return reply({error:"Nie udało się zapisać zweryfikowanego planu."},400);}}
