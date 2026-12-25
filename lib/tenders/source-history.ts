import {sourceDiagnostics} from "./source-diagnostics";
import {warsawSlot} from "./policy";
const HOUR=3600000,DAY=86400000;
export const SOURCE_HISTORY_LIMIT=90;
export const NEXUS_RETENTION_HOURS=336;
export const HISTORY_ALERT_THRESHOLD=3;
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const count=(v:unknown,max=Number.MAX_SAFE_INTEGER)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max?v:null;
const time=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
const dayValid=(d:unknown):d is string=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const previousDay=(day:string,n=1)=>new Date(Date.parse(day)-n*DAY).toISOString().slice(0,10);
export function historyBounds(now:Date,days:30|90){const today=warsawSlot(now).date;return {from:previousDay(today,days),to:previousDay(today)};}
type State="ok"|"partial"|"error"|"missing"|"unknown";
export type SourceDay={state:State,count:number|null,cause:"provider"|"processing"|"unconfirmed"|null,diagnostics:string[]};
const missingSource=(cause:SourceDay["cause"]=null):SourceDay=>({state:"missing",count:null,cause,diagnostics:[]});
function sourceDay(source:string,run:HistoryRun|null):SourceDay{
 if(!run||run.status==="running"||time(run.finished_at)===null)return missingSource();
 const rows=Array.isArray(run.sources)?run.sources.map(object).filter(x=>x?.source===source):[];
 if(!rows.length)return missingSource(run.status==="error"?"unconfirmed":null);
 const row=rows[0]!,state=rows.length===1&&["ok","partial","error"].includes(String(row.status))?row.status as State:"unknown";
 const diagnostic=sourceDiagnostics(row.message,state);
 const message=typeof row.message==="string"?row.message.slice(0,6000):"";
 const cause=state==="ok"?null:/\bHTTP (?:429|403|5\d{2})\b/.test(message)?"provider":/niespójna|niepełne lub niepoprawne rekordy|nieoczekiwany format|sprzeczne kopie|limit stron|kursora/i.test(message)?"processing":"unconfirmed";
 return {state,count:rows.length===1?count(row.count):null,cause,diagnostics:rows.length>1?["Sprzeczne wpisy o stanie źródła."]:diagnostic};
}
export type BipDay={checked:number,limited:number,unavailable:number,deferred:number|null};
function bipDay(run:HistoryRun|null):BipDay|null{
 if(!run||run.status==="running"||time(run.finished_at)===null||!Array.isArray(run.bip)||run.bip.length>32)return null;
 const rows=run.bip.map(object);const ids=new Set<string>();
 let checked=0,limited=0,unavailable=0;
 for(const r of rows){if(!r||typeof r.sourceId!=="string"||!r.sourceId||ids.has(r.sourceId)||!["checked","unavailable"].includes(String(r.status))||typeof r.limited!=="boolean")return null;
  ids.add(r.sourceId);if(r.status==="checked"){checked++;if(r.limited)limited++;}else unavailable++;
 }
 return {checked,limited,unavailable,deferred:count(run.bipDeferred)};
}
const keys=["full","partial","stale","error","abandoned","cancelled","unknown","missing"] as const;
type NexusState=typeof keys[number];
type Counts=Record<NexusState,number>;
export type NexusDay=Counts&{day:string,hours:number};
const emptyCounts=():Counts=>({full:0,partial:0,stale:0,error:0,abandoned:0,cancelled:0,unknown:0,missing:0});
function expectedHours(day:string){
 // Count UTC hour starts belonging to the exact Warsaw civil day, including DST.
 const base=Date.parse(day);let n=0;for(let t=base-3*HOUR;t<base+26*HOUR;t+=HOUR)if(warsawSlot(new Date(t)).date===day)n++;return n;
}
function nexusWindow(v:unknown){
 const r=object(v),start=time(r?.windowStart),end=time(r?.windowEnd);
 if(start===null||end===null||start%HOUR!==0||end-start!==HOUR||!r)return null;
 const state=r.state,finished=time(r.finishedAt),claimed=time(r.claimedAt),modified=time(r.sourceModifiedAt);
 if(!["not_captured","abandoned","running","cancelled","ok","partial","error"].includes(String(state)))return null;
 if(state!=="not_captured"&&(claimed===null||claimed<end))return null;
 if(state==="not_captured"&&(claimed!==null||finished!==null))return null;
 if(["abandoned","running"].includes(String(state))&&finished!==null)return null;
 if(["cancelled","ok","partial","error"].includes(String(state))&&(finished===null||claimed===null||finished<claimed))return null;
 let kind:NexusState="unknown";
 // Missing is lack of a stored claim, not evidence that the scheduler was enabled.
 if(state==="not_captured"&&claimed===null&&finished===null)kind="missing";
 else if(state==="abandoned"&&claimed!==null&&finished===null)kind="abandoned";
 else if(state==="running"&&claimed!==null&&finished===null)kind="unknown";
 else if(finished!==null&&claimed!==null&&claimed>=end&&finished>=claimed){
  if(state==="cancelled")kind="cancelled";
  else if(r.freshness==="stale"&&modified!==null&&(modified<end-5*60000||modified>claimed))kind="stale";
  else if(state==="error")kind="error";
  else if(r.freshness==="verified"&&modified!==null&&modified>=end-5*60000&&modified<=claimed&&state==="ok")kind="full";
  else if(r.freshness==="verified"&&modified!==null&&modified>=end-5*60000&&modified<=claimed&&state==="partial")kind="partial";
 }
 return {start,kind};
}
export type NexusSnapshot={version:1,asOf:string,days:NexusDay[]};
export function captureNexusHistory(coverage:unknown,now:Date):NexusSnapshot|null{
 const data=object(coverage);if(!Array.isArray(data?.windows)||data.windows.length>NEXUS_RETENTION_HOURS)return null;
 const windows=data.windows.map(nexusWindow);if(windows.some(w=>!w))return null;
 const seen=new Set<number>(),groups=new Map<string,Counts>();
 const today=warsawSlot(now).date,valid=windows.filter((w):w is NonNullable<typeof w>=>Boolean(w)).sort((a,b)=>a.start-b.start);
 const first=valid.find(w=>w.kind!=="missing");if(!first)return {version:1,asOf:now.toISOString(),days:[]};
 const firstDay=warsawSlot(new Date(first.start)).date;
 for(const w of valid){if(seen.has(w.start)||w.start+HOUR>now.valueOf())return null;seen.add(w.start);
  const day=warsawSlot(new Date(w.start)).date;if(day<firstDay||day>=today)continue;
  const c=groups.get(day)??emptyCounts();c[w.kind]++;groups.set(day,c);
 }
 const days:NexusDay[]=[];for(const [day,c] of groups){const hours=expectedHours(day);if(keys.reduce((n,k)=>n+c[k],0)===hours)days.push({day,hours,...c});}
 return {version:1,asOf:now.toISOString(),days};
}
function readSnapshot(value:unknown,runDay:string):NexusSnapshot|null{
 const v=object(value),t=time(v?.asOf);if(v?.version!==1||t===null||warsawSlot(new Date(t)).date!==runDay||!Array.isArray(v.days)||v.days.length>15)return null;
 const days:NexusDay[]=[],seen=new Set<string>();
 for(const val of v.days){const r=object(val);if(!r||!dayValid(r.day)||r.day>=runDay||r.day<previousDay(runDay,15)||seen.has(r.day)||r.hours!==expectedHours(r.day))return null;
  const c=emptyCounts();for(const k of keys){const n=count(r[k],25);if(n===null)return null;c[k]=n;}if(keys.reduce((n,k)=>n+c[k],0)!==r.hours)return null;
  seen.add(r.day);days.push({day:r.day,hours:r.hours as number,...c});
 }
 return {version:1,asOf:new Date(t).toISOString(),days};
}
export type HistoryRun={run_key:string,status:string,finished_at?:string|null,sources?:unknown,bip?:unknown,bipDeferred?:unknown,nexus?:unknown};
const consecutive=(states:readonly boolean[])=>{const i=states.findIndex(x=>!x);return i===-1?states.length:i;};
export function buildSourceHistory(runs:readonly HistoryRun[],liveCoverage:unknown,now:Date,days:30|90){
 const {from,to}=historyBounds(now,days),today=warsawSlot(now).date;
 const byDay=new Map<string,HistoryRun|null>(),archive=new Map<string,NexusDay>();
 // Accept only deterministic daily records. Newer real snapshots supersede earlier
 // copies of the same civil day, but never manufacture historical windows.
 const ordered=[...runs].slice(0,SOURCE_HISTORY_LIMIT+1).sort((a,b)=>a.run_key.localeCompare(b.run_key));
 for(const r of ordered){const day=r.run_key.slice(6);if(r.run_key!=="daily:"+day||!dayValid(day)||day<from||day>today)continue;
  if(byDay.has(day)){byDay.set(day,null);continue;}byDay.set(day,r);
  if(r.status==="running"||time(r.finished_at)===null)continue;
  const snapshot=readSnapshot(r.nexus,day);if(snapshot)for(const d of snapshot.days)archive.set(d.day,d);
 }
 const live=captureNexusHistory(liveCoverage,now);
 if(live)for(const d of live.days)archive.set(d.day,d);
 const entries=Array.from({length:days},(_,i)=>{const day=previousDay(today,i+1),run=byDay.get(day)??null;return {day,scan:run&&["ok","partial","error","running"].includes(run.status)?run.status:null,bzp:sourceDay("bzp",run),ted:sourceDay("ted",run),bip:bipDay(run),nexus:archive.get(day)??null};});
 const alerts:{source:string,count:number,unit:"days"|"hours"}[]=[];
 for(const s of ["bzp","ted"] as const){const n=consecutive(entries.map(d=>["partial","error"].includes(d[s].state)||d[s].cause==="unconfirmed"&&d.scan==="error"));if(n>=HISTORY_ALERT_THRESHOLD)alerts.push({source:s,count:n,unit:"days"});}
 const b=consecutive(entries.map(d=>Boolean(d.bip&&d.bip.unavailable+d.bip.limited>0)));if(b>=HISTORY_ALERT_THRESHOLD)alerts.push({source:"bip",count:b,unit:"days"});
 const hourRows=object(liveCoverage)?.windows;
 if(live&&Array.isArray(hourRows)){const w=hourRows.map(nexusWindow).filter((x):x is NonNullable<typeof x>=>Boolean(x)).sort((a,b)=>b.start-a.start);
  const n=consecutive(w.map((x,i)=>["partial","stale","error","abandoned"].includes(x.kind)&&(i===0||w[i-1].start-x.start===HOUR)));if(n>=HISTORY_ALERT_THRESHOLD)alerts.push({source:"nexus",count:n,unit:"hours"});
 }
 return {from,to,days,entries,alerts,liveNexusAvailable:live!==null,retentionHours:NEXUS_RETENTION_HOURS,threshold:HISTORY_ALERT_THRESHOLD};
}
export type SourceHistory=ReturnType<typeof buildSourceHistory>;
