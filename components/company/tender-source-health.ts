export type SourceRun={status?:string;created_at?:string;finished_at?:string;summary?:unknown};
export type SourceHealth={source:string;configured:boolean;latest:{status:string;count:number|null;at:string|null;mode:string|null;scope:string|null}|null;lastSuccessfulAt:string|null};
const object=(o:unknown):Record<string,unknown>|null=>o&&typeof o==="object"&&!Array.isArray(o)?o as Record<string,unknown>:null;
const timestamp=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?v:null;
export function sourceHealth(source:string,configured:readonly string[],runs:readonly SourceRun[]):SourceHealth{
 let latest:SourceHealth["latest"]=null,lastSuccessfulAt:string|null=null;
 const ordered=[...runs].sort((a,b)=>(Date.parse(b.created_at??"")||0)-(Date.parse(a.created_at??"")||0));
 for(const run of ordered){
  const summary=object(run.summary);if(!Array.isArray(summary?.sources))continue;
  const v=summary.sources.map(object).find(x=>x?.source===source);if(!v)continue;
  const at=timestamp(run.finished_at)??timestamp(run.created_at),mode=typeof summary.mode==="string"?summary.mode:null;
  const scope=mode==="regional"&&typeof summary.province==="string"?`${summary.province} · ${typeof summary.window==="string"?summary.window:"ostatnie 14 dni"}`:null;
  const status=typeof v.status==="string"&&["ok","partial","error"].includes(v.status)?v.status:"unknown";
  if(!latest)latest={status,count:typeof v.count==="number"&&Number.isFinite(v.count)&&v.count>=0?v.count:null,at,mode,scope};
  if(!lastSuccessfulAt&&status==="ok"&&at)lastSuccessfulAt=at;
 }
 return {source,configured:configured.includes(source),latest,lastSuccessfulAt};
}
