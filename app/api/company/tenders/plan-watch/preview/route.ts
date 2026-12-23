import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {previewOfficialPlan,OfficialPlanError} from "@/lib/tenders/official-plan";
export const runtime="nodejs";
export const maxDuration=30;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(req:Request){try{
 const origin=req.headers.get("origin"),url=new URL(req.url);
 if(origin&&origin!==url.origin)return reply({error:"Niedozwolone źródło żądania."},403);
 if(req.headers.get("content-type")!=="application/json")return reply({error:"Oczekiwano JSON."},415);
 const u=await getRequestUser(req);if(!u)return reply({error:"Brak aktywnej sesji."},401);
 const workspaceId=url.searchParams.get("workspaceId")??"";
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId)||!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu do planów tej firmy."},403);
 const reader=req.body?.getReader();if(!reader)return reply({error:"Brak danych."},400);
 const parts:Uint8Array[]=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>2048){await reader.cancel();return reply({error:"Limit żądania."},413);}parts.push(value);}}finally{reader.releaseLock();}
 const b=JSON.parse(Buffer.concat(parts,total).toString("utf8"));
 if(!b||typeof b.ref!=="string"||b.ref.length>40||!Number.isInteger(b.revision)||b.revision<1)return reply({error:"Wpisz dokładny numer nowej wersji planu i odczytaj zapisany portfel."},400);
 const {data,error}=await createServiceSupabaseClient().from("tender_plan_watch").select("revision,observations").eq("workspace_id",workspaceId).maybeSingle();
 if(error)return reply({error:"Nie udało się odczytać portfela."},500);
 if(!data||data.revision!==b.revision)return reply({error:"Portfel uległ zmianie. Odczytaj ponownie przed sprawdzeniem."},409);
 return reply({...await previewOfficialPlan(data.observations,b.ref),revision:data.revision});
 }catch(e){if(e instanceof OfficialPlanError)return reply({error:e.message},e.status);
 return reply({error:"Nie udało się bezpiecznie odczytać wskazanego oficjalnego PDF. Nie zapisano pozycji, nie potwierdzono aktualności planu."},400);}}
