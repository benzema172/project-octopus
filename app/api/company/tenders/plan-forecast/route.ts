import {NextResponse} from "next/server";
import {getRequestUser} from "@/lib/auth";
import {getWorkspaceRoleForUser} from "@/lib/data/workspace";
import {hasDomainAccess} from "@/lib/authorization";
import {createServiceSupabaseClient} from "@/lib/supabase/service";
import {forecastRows} from "@/lib/tenders/plan-forecast-view";
import initialForecast from "@/lib/tenders/plan-forecast-initial.json";
import type {PlanForecast} from "@/lib/tenders/plan-forecast";
import type {PlanOpportunity} from "@/lib/tenders/plan-radar";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(req:Request){try{
 const u=await getRequestUser(req);if(!u)return reply({error:"Brak aktywnej sesji."},401);
 const workspaceId=new URL(req.url).searchParams.get("workspaceId")??"";
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(workspaceId)||!await getWorkspaceRoleForUser(u,workspaceId)||!await hasDomainAccess({workspaceId,userId:u.id,domain:"investments",level:"read",projectId:null}))return reply({error:"Brak dostępu do planów tej firmy."},403);
 const db=createServiceSupabaseClient();
 const [runs,portfolio,hintRuns]=await Promise.all([
  db.from("tender_scan_runs").select("finished_at,forecast:summary->planForecast").eq("workspace_id",workspaceId).like("run_key","daily:%").not("finished_at","is",null).not("summary->planForecast","is",null).order("finished_at",{ascending:false}).limit(10),
  db.from("tender_plan_watch").select("observations").eq("workspace_id",workspaceId).maybeSingle(),
  db.from("tender_scan_runs").select("hints:summary->noticePlanHints").eq("workspace_id",workspaceId).like("run_key","daily:%").not("finished_at","is",null).order("finished_at",{ascending:false}).limit(5)
 ]);
 if(runs.error||portfolio.error||hintRuns.error)return reply({error:"Nie odczytano zapisanych planów."},500);
 const saved=(runs.data??[]) as unknown as {forecast:PlanForecast|null;hints:unknown}[];
 const snapshots=saved.flatMap(r=>r.forecast?[r.forecast]:[]),latest=snapshots[0];
 const initial=!latest?initialForecast as PlanForecast:null;
 const displaySnapshots=[...snapshots,initialForecast as PlanForecast];
 const displayLatest=latest??initial;
 return reply({rows:forecastRows(displaySnapshots,(portfolio.data?.observations??[]) as PlanOpportunity[],(hintRuns.data??[]).map(r=>({noticePlanHints:r.hints}))),initial:!!initial,latest:displayLatest?{checkedAt:displayLatest.checkedAt,plans:displayLatest.plans.map(({ref,publisher,publicationDate,planYear,warnings,records})=>({ref,publisher,publicationDate,planYear,warnings,count:records.length})),unavailable:displayLatest.unavailable,deferred:displayLatest.deferred}:null,historyRuns:snapshots.length});
 }catch{return reply({error:"Nie udało się odczytać inwestycji przewidywanych."},500);}}
