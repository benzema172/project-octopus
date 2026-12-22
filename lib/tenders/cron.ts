import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { fetchTenderFeeds } from "./scanner";
import { runTenderScan, isTenderRelevant, type ScanSettings } from "./run-scan";
import { warsawSlot } from "./policy";

const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
export async function tenderDailyCron(request: Request, secret: string | undefined) {
  const given=request.headers.get("authorization")?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if(!secret || !given || Buffer.byteLength(secret)!==Buffer.byteLength(given) || !timingSafeEqual(Buffer.from(secret),Buffer.from(given)))
    return json({error:"Brak uprawnień do automatyzacji."},401);
  const now=new Date();
  const slot=warsawSlot(now);
  // One UTC schedule for CEST and one for CET; the out-of-window invocation
  // has no database/provider side effects. Hobby delivery is within the hour.
  if(slot.hour!==20)return json({ok:true,skipped:"poza godziną 20:00 Europe/Warsaw",day:slot.date});
  try{
    const db=createServiceSupabaseClient();
    const {data,error}=await db.from("tender_settings").select("*").eq("enabled",true).order("workspace_id").limit(51).returns<Array<ScanSettings & {workspace_id:string}>>();
    if(error)throw error;
    if(!data?.length)return json({ok:true,workspaces:0});
    // Public feed results can be fetched once, then filtered per workspace.
    const all=await fetchTenderFeeds({now,sources:[...new Set(data.flatMap(s=>s.sources))],geocodeRelevant:n=>data.some(s=>s.sources.includes(n.source)&&isTenderRelevant(n,s.keywords,s.industries))});
    const results=[];
    for(const settings of data.slice(0,50)){
      try{
        const allowed=new Set(settings.sources);
        const scan=await runTenderScan({workspaceId:settings.workspace_id,settings,mode:"daily",now,
          feeds:{notices:all.notices.filter(n=>allowed.has(n.source)),sources:all.sources.filter(n=>allowed.has(n.source)),geocoding:all.geocoding}});
        results.push({workspaceId:settings.workspace_id,status:scan.status});
      }catch{results.push({workspaceId:settings.workspace_id,status:"error"});}
    }
    const incomplete=data.length>50 || results.some(r=>r.status==="error"||r.status==="partial");
    return json({ok:!incomplete,workspaces:results.length,day:slot.date,incomplete,results},incomplete?207:200);
  }catch{return json({error:"Nie udało się wykonać skanu przetargów."},503);}
}
