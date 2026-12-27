import "server-only";
import {captureNexusHistory,NEXUS_RETENTION_HOURS,type NexusSnapshot} from "./source-history";
import {scanLocalBipIndexes} from "./local-bip-scan";
import {capWagrowiecScope,wagrowiecSourceScope} from "./wagrowiec-source-scope";
import {readPlanForecast} from "./plan-forecast";
import {recheckRequiredBzpFacts} from "./required-facts-source-recheck";
import {readRequiredPlanPriorities} from "./required-plan-loader";
import {discoverOfficialPlans} from "./plan-discovery";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createServiceSupabaseClient } from "@/lib/supabase/service";
import { fetchTenderFeeds, localityPriority } from "./scanner";
import { runTenderScan, isTenderRelevant, type ScanSettings } from "./run-scan";
import { warsawSlot,tenderPlanScanDay } from "./policy";
import { isBzpProvince,isRegionalWindow,type BzpProvince,type RegionalWindow } from "./bzp-regions";
import { operationalLog, requestIdFrom } from "../observability/server-logger";

const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{"Cache-Control":"no-store"}});
function equalSecret(a: string, b: string) {
  return Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
function validScheduledSignature(authorization:string|null,secret:string,now:Date,repairWorkspace?:string,regionalProvince?:BzpProvince,regionalWindow?:RegionalWindow) {
  const match=authorization?.match(/^TenderLoop (v1|v2):(\d{10}):([a-f0-9]{64})$/);
  if(!match)return false;
  const version=regionalWindow===undefined?"v1":"v2";
  if(match[1]!==version)return false;
  const issued=Number(match[2]);
  const elapsed=Math.floor(now.valueOf()/1000)-issued;
  if(elapsed< -30||elapsed>300||warsawSlot(new Date(issued*1000)).date!==warsawSlot(now).date)return false;
  const message=repairWorkspace&&regionalProvince?(regionalWindow===undefined?`tenderloop:regional:v1:${repairWorkspace}:${regionalProvince}:${issued}`:`tenderloop:regional:v2:${repairWorkspace}:${regionalProvince}:${regionalWindow}:${issued}`):repairWorkspace?`tenderloop:repair:v1:${repairWorkspace}:${issued}`:`tenderloop:daily:v1:${issued}`;
  const expected=createHmac("sha256",secret).update(message).digest("hex");
  return equalSecret(expected,match[3]);
}
export async function tenderDailyCron(request: Request, secret: string | undefined, options: { signed?: boolean; repairWorkspace?: string; regionalProvince?:BzpProvince; regionalWindow?:RegionalWindow } = {}) {
  const requestId=requestIdFrom(request);
  const started=performance.now();
  const route=new URL(request.url).pathname;
  const log=(level:"info"|"warn"|"error",event:string,status:number,meta:Record<string,string|number|boolean>={})=>
    operationalLog(level,{event,route,method:request.method,module:"tenderloop",requestId,status,durationMs:performance.now()-started,meta});
  const authorization=request.headers.get("authorization");
  const now=new Date();
  const given=authorization?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
  if(!secret || !(options.signed?validScheduledSignature(authorization,secret,now,options.repairWorkspace,options.regionalProvince,options.regionalWindow):given&&equalSecret(secret,given)))
    { log("warn","tenderloop_cron.unauthorized",401,{configured:Boolean(secret)}); return json({error:"Brak uprawnień do automatyzacji."},401); }
  const slot=warsawSlot(now);
  const regional=options.regionalProvince;
  if((regional&&(!options.repairWorkspace||!isBzpProvince(regional)))||(options.regionalWindow!==undefined&&(!regional||!isRegionalWindow(options.regionalWindow))))return json({error:"Nieprawidłowy zakres regionalny."},400);
  // One UTC schedule for CEST and one for CET; the out-of-window invocation
  // has no database/provider side effects. Hobby delivery is within the hour.
  if(!options.signed&&slot.hour!==20)return json({ok:true,skipped:"poza godziną 20:00 Europe/Warsaw",day:slot.date});
  try{
    const db=createServiceSupabaseClient();
    const profiles=db.from("tender_settings").select("*").eq("enabled",true);
    const {data,error}=await (options.repairWorkspace?profiles.eq("workspace_id",options.repairWorkspace):profiles).order("workspace_id").limit(51).returns<Array<ScanSettings & {workspace_id:string}>>();
    if(error)throw error;
    if(!data?.length){log("info","tenderloop_cron.no_profiles",200);return json({ok:true,workspaces:0});}
    // Public feed results can be fetched once, then filtered per workspace.
    let all: ReturnType<typeof fetchTenderFeeds> | undefined;
    const effective=data.map(capWagrowiecScope);
    const localScope=regional||options.repairWorkspace?null:wagrowiecSourceScope(effective);
    const loadShared=()=>all??=fetchTenderFeeds({now,...(localScope&&{localScope}),deferAddresses:true,sources:[...new Set(data.flatMap(s=>s.sources))],...(regional&&{regionalProvince:regional,...(options.regionalWindow&&{regionalWindow:options.regionalWindow})}),geocodeRelevant:n=>effective.some(s=>s.sources.includes(n.source)&&isTenderRelevant(n,s.keywords,s.industries)),geocodePriority:n=>localityPriority(n,effective.filter(s=>s.sources.includes(n.source)&&isTenderRelevant(n,s.keywords,s.industries)))});
    let plans:ReturnType<typeof discoverOfficialPlans>|undefined;
    const sunday=tenderPlanScanDay(now);
    const loadPlans=()=>plans??=discoverOfficialPlans(fetch,undefined,localScope??undefined);
    let forecast:ReturnType<typeof readPlanForecast>|undefined;
    const loadForecast=()=>forecast??=Promise.all([loadPlans(),readRequiredPlanPriorities(db,effective,now).catch(()=>[])]).then(([d,priority])=>readPlanForecast(d.candidates,now,undefined,priority));
    let localBips:ReturnType<typeof scanLocalBipIndexes>|undefined;
    const loadBips=()=>localBips??=scanLocalBipIndexes(localScope!,now);
    let nexusHistory:Promise<NexusSnapshot|null>|undefined;
    const loadNexusHistory=()=>nexusHistory??=Promise.resolve(db.rpc("tender_open_nexus_coverage",{p_hours:NEXUS_RETENTION_HOURS})).then(r=>r.error?null:captureNexusHistory(r.data,new Date())).catch(()=>null);
    const results=[];
    for(const settings of effective.slice(0,50)){
      try{
        const allowed=new Set(settings.sources);
        const scan=await runTenderScan({workspaceId:settings.workspace_id,settings,mode:regional?"regional":options.repairWorkspace?"repair":"daily",...(regional&&{regionalProvince:regional,...(options.regionalWindow&&{regionalWindow:options.regionalWindow})}),now,...(localScope&&{localScope,loadLocalBips:loadBips}),
          ...(sunday&&!regional&&!options.repairWorkspace&&{loadPlanDiscovery:loadPlans,loadPlanForecast:loadForecast}),
          ...(!sunday&&!regional&&!options.repairWorkspace&&effective.length===1&&allowed.has("bzp")&&{recheckRequiredFacts:(fresh:Awaited<ReturnType<typeof fetchTenderFeeds>>["notices"])=>recheckRequiredBzpFacts({db,workspaceId:settings.workspace_id,settings,now,fresh})}),
          ...(!regional&&!options.repairWorkspace&&settings.open_nexus_daily_enabled===true&&{loadNexusHistory}),
          loadFeeds:async()=>{const feeds=await loadShared();return {notices:feeds.notices.filter(n=>allowed.has(n.source)),sources:feeds.sources.filter(n=>allowed.has(n.source)),geocoding:feeds.geocoding};}});
        results.push({workspaceId:settings.workspace_id,status:scan.status});
      }catch{results.push({workspaceId:settings.workspace_id,status:"error"});}
    }
    const incomplete=data.length>50 || results.some(r=>r.status!=="ok");
    log(incomplete?"warn":"info","tenderloop_cron.finished",incomplete?207:200,{workspaces:results.length,failed:results.filter(r=>r.status!=="ok").length,day:slot.date});
    return json({ok:!incomplete,workspaces:results.length,day:slot.date,incomplete,...(!options.signed&&{results})},incomplete?207:200);
  }catch{log("error","tenderloop_cron.failed",503,{day:slot.date});return json({error:"Nie udało się wykonać skanu przetargów."},503);}
}
