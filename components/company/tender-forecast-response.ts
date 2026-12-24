import type {ForecastRow} from "../../lib/tenders/plan-forecast-view";
export type ForecastResponse={initial?:boolean;rows:ForecastRow[];latest:{checkedAt:string;plans:{ref:string;publisher:string;count:number;warnings:string[]}[];unavailable:{ref:string;sourceId:string}[];deferred:number}|null;historyRuns:number};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const text=(x:unknown):x is string=>typeof x==="string";
const nullableText=(x:unknown)=>x===null||text(x);
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);
const nonnegative=(x:unknown)=>finite(x)&&x>=0;
const integer=(x:unknown)=>nonnegative(x)&&Number.isSafeInteger(x);
const nullableAmount=(x:unknown)=>x===null||nonnegative(x);
const https=(x:unknown)=>{if(!text(x))return false;try{const u=new URL(x);return u.protocol==="https:"&&!u.username&&!u.password;}catch{return false;}};
const strings=(x:unknown)=>Array.isArray(x)&&x.every(text);
function rowOkay(x:unknown){
 if(!record(x)||!["ref","family","position","publicationDate","title","period"].every(k=>text(x[k]))||!integer(x.version)||!integer(x.page)||!integer(x.planYear)||!["added","changed","withdrawn","none","unknown"].includes(String(x.change))||!nullableAmount(x.amountNet)||!https(x.source)||!nullableText(x.publisher)||!nullableText(x.locationHint)||!strings(x.industries)||typeof x.older!=="boolean"||!["automatic","verified","initial"].includes(String(x.origin))||!nullableText(x.observedAt))return false;
 if(x.publishedNotice!==null&&!https(x.publishedNotice))return false;
 if(x.location!==null){const l=x.location;if(!record(l)||!text(l.name)||!finite(l.lat)||Math.abs(l.lat)>90||!finite(l.lon)||Math.abs(l.lon)>180||!nonnegative(l.accuracy))return false;}
 if(x.previous!==null){const p=x.previous;if(!record(p)||!nullableAmount(p.amountNet)||!text(p.period)||!text(p.title)||!text(p.ref))return false;}
 return true;
}
export function readForecastResponse(raw:unknown):ForecastResponse{
 if(!record(raw)||!Array.isArray(raw.rows)||!raw.rows.every(rowOkay)||!integer(raw.historyRuns)||(raw.initial!==undefined&&typeof raw.initial!=="boolean"))throw Error("Serwer nie zwrócił poprawnych danych planowanych inwestycji.");
 const latest=raw.latest;
 if(latest!==null&&(!record(latest)||!text(latest.checkedAt)||!integer(latest.deferred)||!Array.isArray(latest.plans)||!latest.plans.every(x=>record(x)&&text(x.ref)&&text(x.publisher)&&integer(x.count)&&strings(x.warnings))||!Array.isArray(latest.unavailable)||!latest.unavailable.every(x=>record(x)&&text(x.ref)&&text(x.sourceId))))throw Error("Serwer nie zwrócił poprawnego pokrycia planów.");
 return raw as unknown as ForecastResponse;
}
