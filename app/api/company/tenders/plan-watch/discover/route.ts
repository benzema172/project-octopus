import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {discoverOfficialPlans,planSources} from "@/lib/tenders/plan-discovery";
import {previewOfficialPlan,OfficialPlanError} from "@/lib/tenders/official-plan";
import {recentNoticePlanHints,WAGROWIEC_CITY_PLAN} from "@/lib/tenders/notice-plan-references";
export const runtime="nodejs";
export const maxDuration=60;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function auth(req:Request){const url=new URL(req.url),origin=req.headers.get("origin");if(origin&&origin!==url.origin)return reply({error:"Niedozwolone źródło żądania."},403);const u=await getRequestUser(req);if(!u)return reply({error:"Brak aktywnej sesji."},401);const workspaceId=url.searchParams.get("workspaceId")??"";if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId)||!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu."},403);return workspaceId;}
export async function GET(req:Request){try{
 const workspace=await auth(req);if(workspace instanceof Response)return workspace;
 const {data,error}=await createServiceSupabaseClient().from("tender_scan_runs").select("summary,finished_at").eq("workspace_id",workspace).like("run_key","daily:%").order("finished_at",{ascending:false,nullsFirst:false}).limit(14);
 if(error)return reply({error:"Nie odczytano skanów BIP."},500);
 return reply({discovery:data?.find(r=>r.summary?.planDiscovery)?.summary.planDiscovery??null,catalog:planSources(),noticePlans:recentNoticePlanHints((data??[]).map(r=>r.summary)),citySeed:WAGROWIEC_CITY_PLAN});
 }catch{return reply({error:"Nie odczytano skanów BIP."},500);}}
export async function POST(req:Request){try{
 const workspace=await auth(req);if(workspace instanceof Response)return workspace;
 if(req.headers.get("content-type")!=="application/json")return reply({error:"Oczekiwano JSON."},415);
 const reader=req.body?.getReader();if(!reader)return reply({error:"Brak danych."},400);
 const parts:Uint8Array[]=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>2048){await reader.cancel();return reply({error:"Limit żądania."},413);}parts.push(value);}}finally{reader.releaseLock();}
 const b=JSON.parse(Buffer.concat(parts,total).toString("utf8"));
 if(b?.action==="scan")return reply({discovery:await discoverOfficialPlans(),catalog:planSources()});
 if(!(b?.action==="preview"&&planSources().some(s=>s.id===b.sourceId)||b?.action==="preview_notice")||typeof b.ref!=="string"||!/^\d{4}\/BZP \d{8}\/\d{2}\/P$/.test(b.ref)||!Number.isInteger(b.revision)||b.revision<0)return reply({error:"Nieprawidłowy numer planu lub źródło."},400);
 const {data,error}=await createServiceSupabaseClient().from("tender_plan_watch").select("revision,observations").eq("workspace_id",workspace).maybeSingle();
 if(error)return reply({error:"Nie odczytano portfela."},500);
 if((data?.revision??0)!==b.revision)return reply({error:"Portfel uległ zmianie. Odczytaj ponownie."},409);
 if(b.action==="preview_notice"){
   const scans=await createServiceSupabaseClient().from("tender_scan_runs").select("summary,finished_at").eq("workspace_id",workspace).like("run_key","daily:%").order("finished_at",{ascending:false,nullsFirst:false}).limit(5);
   if(scans.error)return reply({error:"Nie odczytano zapisanych odnośników BZP."},500);
   const candidate=recentNoticePlanHints((scans.data??[]).map(r=>r.summary)).items.find(x=>x.ref===b.ref);
   if(!candidate&&b.ref!==WAGROWIEC_CITY_PLAN.ref)return reply({error:"Numer nie pochodzi z ostatnich zapisanych ogłoszeń tej firmy ani zweryfikowanego planu startowego."},404);
   const result=await previewOfficialPlan(data?.observations??[],b.ref,fetch,true);
   return reply({...result,revision:b.revision,evidence:candidate?.noticeUrl??WAGROWIEC_CITY_PLAN.source});
 }
 // Exact ref must be linked by a fresh index from the fixed source, not a guessed number.
 const found=await discoverOfficialPlans(fetch,b.sourceId);
 const candidate=found.candidates.find(x=>x.ref===b.ref);
 if(!candidate)return reply({error:"Nie znaleziono dokładnego odnośnika w tym sprawdzeniu BIP. Nie potwierdzono aktualności planu."},404);
 return reply({...await previewOfficialPlan(data?.observations??[],candidate.ref,fetch,true),revision:b.revision,evidence:candidate.evidence});
 }catch(e){if(e instanceof OfficialPlanError)return reply({error:e.message},e.status);return reply({error:"Nie udało się bezpiecznie odczytać publicznego źródła."},400);}}
