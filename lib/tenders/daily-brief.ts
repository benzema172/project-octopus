import {sourceDiagnostics} from "./source-diagnostics";
import {classifyTenderIndustries, INDUSTRY_CATALOG} from "./industries";
import {readNoticeFormalEvidence,type NoticeFormalEvidence} from "./notice-formal";
import {readNoticePlanReference,readNoticePlanHints,type NoticePlanReference} from "./notice-plan-references";

export type DailyHighlight = {
  id:string; kind:"new"|"change"; title:string; source:string; sourceUrl:string;
  location:"inside"|"borderline"|"mixed"|"unknown"|null; workLocation:string|null;
  deadline:string|null; previousDeadline?:string|null; changeSourceUrl?:string|null; industries:string[]; formal?:NoticeFormalEvidence;plan?:NoticePlanReference;
};
export const HIGHLIGHT_LIMIT=12;
const record=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const count=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
const str=(v:unknown,max=350)=>typeof v==="string"&&v.trim()?v.trim().slice(0,max):null;
const date=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const https=(v:unknown)=>{if(typeof v!=="string")return null;try{const u=new URL(v);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}};
const locOrder={inside:0,borderline:1,mixed:2,unknown:3};
const due=(d:string|null)=>d?Date.parse(d):Infinity;
export function industryHints(title:string,cpv?:readonly string[]|null){return classifyTenderIndustries({title,cpv}).map(k=>INDUSTRY_CATALOG[k]);}
export function rankDailyHighlights(items:readonly DailyHighlight[]){
  const byId=new Map<string,DailyHighlight>();
  for(const item of items){
    const previous=byId.get(item.id);
    // Keep an admitted case's original location and industry, but apply its latest
    // recorded deadline and link to the modification. No title-based merging.
    if(previous?.kind==="new"&&item.kind==="change")byId.set(item.id,{...previous,deadline:item.deadline,previousDeadline:previous.previousDeadline??item.previousDeadline,changeSourceUrl:item.sourceUrl,formal:undefined,plan:undefined});
    else if(previous?.kind==="change"&&item.kind==="change")byId.set(item.id,{...item,previousDeadline:previous.previousDeadline});
    else byId.set(item.id,item);
  }
  const sorted=[...byId.values()].sort((a,b)=>Number(b.kind==="change")-Number(a.kind==="change")||
    (a.location===null?4:locOrder[a.location])-(b.location===null?4:locOrder[b.location])||
    due(a.deadline)-due(b.deadline)||a.id.localeCompare(b.id));
  return {total:sorted.length,items:sorted.slice(0,HIGHLIGHT_LIMIT)};
}
export type ScanBriefRun={id?:string;run_key?:string;status?:string;created_at?:string;started_at?:string;finished_at?:string;summary?:unknown};
const statuses:Record<string,string>={ok:"Zakończony",partial:"Częściowy",error:"Błąd",running:"W toku",skipped:"Pominięty"};
export function scanBrief(run:ScanBriefRun){
  const summary=record(run.summary),scope=record(summary.scanProfile),geo=record(summary.geocoding),queue=record(summary.deferredReview),review=record(summary.locationReview),plan=record(summary.planDiscovery),csv=record(summary.openNexusDaily),high=record(summary.highlights);
  const local=record(scope.localScope);
  const items:Array<DailyHighlight>=Array.isArray(high.items)?high.items.slice(0,HIGHLIGHT_LIMIT).flatMap(raw=>{
    const v=record(raw),id=str(v.id,100),title=str(v.title),source=str(v.source,32),sourceUrl=https(v.sourceUrl);
    const location=v.location===null?null:typeof v.location==="string"&&Object.hasOwn(locOrder,v.location)?v.location as DailyHighlight["location"]:null;
    if(!id||!title||!source||!sourceUrl||!(v.kind==="new"||v.kind==="change"))return [];
    return [{id,title,source,sourceUrl,kind:v.kind,location,workLocation:str(v.workLocation,250),deadline:date(v.deadline),previousDeadline:date(v.previousDeadline),changeSourceUrl:https(v.changeSourceUrl),...(readNoticeFormalEvidence(v.formal)&&{formal:readNoticeFormalEvidence(v.formal)!}),...(readNoticePlanReference(v.plan)&&{plan:readNoticePlanReference(v.plan)!}),industries:Array.isArray(v.industries)?v.industries.slice(0,8).flatMap(i=>str(i,120)??[]):[]}];
  }):[];
  const sourceRows=Array.isArray(summary.sources)?summary.sources.slice(0,8).map(record):[];
  const sources=["bzp","ted"].flatMap(source=>{
    const matches=sourceRows.filter(v=>v.source===source);if(!matches.length)return [];
    const v=matches[0],status=matches.length===1&&typeof v.status==="string"&&["ok","partial","error"].includes(v.status)?v.status:"unknown";
    return [{source,status,count:matches.length===1?count(v.count):null,message:matches.length>1?"Sprzeczne wpisy o stanie źródła; wynik niepotwierdzony.":sourceDiagnostics(v.message,status).join(" ")||null}];
  });
  const plans=Array.isArray(plan.results)?plan.results.slice(0,40).flatMap(raw=>{
    const v=record(raw),label=str(v.label,100);return label?[{label,status:str(v.status,24),indexStatus:str(v.indexStatus,24),references:count(v.references)}]:[];
  }):[];
  return {mode:str(summary.mode,20)??(run.run_key?.startsWith("daily:")?"daily":null),
    day:str(summary.day,10)??run.run_key?.match(/^daily:(\d{4}-\d{2}-\d{2})$/)?.[1]??null,
    status:run.status??"unknown",statusLabel:statuses[run.status??""]??"Stan nieustalony",
    at:date(run.finished_at)??date(run.started_at)??date(run.created_at),created:count(summary.created),updated:count(summary.updated),
    inside:count(summary.confirmedInside),borderline:count(summary.borderline),unknown:count(summary.unknown),mixed:count(summary.multiMixed),
    geoUpdated:count(summary.geolocationUpdated),geoBlocked:geo.blocked===true,queue:count(queue.queued),queueOverflow:count(queue.overflow),queueFailed:count(queue.failed),reviewFailed:count(review.failed),budgetDeferred:count(review.budgetDeferred),failed:count(summary.failed),revisionConflicts:count(summary.revisionConflicts),
    scope:{area:str(scope.area,100),radius:count(scope.radius),sources:Array.isArray(scope.sources)?scope.sources.filter((s):s is string=>s==="bzp"||s==="ted"):[]},
    localScope:local.label==="Wągrowiec"?{provinces:Array.isArray(local.provinces)?local.provinces.filter(x=>typeof x==="string"&&/^PL\d{2}$/.test(x)):[],nuts:Array.isArray(local.nuts)?local.nuts.filter(x=>typeof x==="string"&&/^PL\d{3}$/.test(x)):[],counties:Array.isArray(local.countyCodes)?local.countyCodes.length:0}:null,
    sources,plans,noticePlans:readNoticePlanHints(summary.noticePlanHints),csv:{state:str(csv.state,30),status:str(csv.status,30),accepted:count(csv.accepted)},highlights:{total:count(high.total),items}};
}
export function latestDailyRun(runs:readonly ScanBriefRun[]){
  return [...runs].filter(r=>scanBrief(r).mode==="daily").sort((a,b)=>(Date.parse(b.created_at??b.started_at??b.finished_at??"")||0)-(Date.parse(a.created_at??a.started_at??a.finished_at??"")||0))[0]??null;
}
