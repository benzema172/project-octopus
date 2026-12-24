import {sourceDiagnostics} from "../../lib/tenders/source-diagnostics";
import {BZP_PROVINCES,isBzpProvince,isRegionalWindow,REGIONAL_WINDOWS} from "../../lib/tenders/bzp-regions";

export type SourceRun={run_key?:string;status?:string;created_at?:string;finished_at?:string;summary?:unknown};
type SourceReading={status:string;count:number|null;at:string|null;mode:string|null;scope:string|null;diagnostics:string[]};
export type SourceHealth={source:string;configured:boolean;latest:SourceReading|null;latestDaily:SourceReading|null;lastSuccessfulAt:string|null;lastSuccessfulScope:string|null};
const object=(o:unknown):Record<string,unknown>|null=>o&&typeof o==="object"&&!Array.isArray(o)?o as Record<string,unknown>:null;
const timestamp=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?v:null;
const count=(v:unknown):number|null=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0?v:null;
const modes=["daily","manual","regional","repair"];
export const sourceModeLabel=(mode:string|null|undefined)=>mode==="daily"?"Dzienny":mode==="manual"?"Ręczny":mode==="regional"?"Uzupełnienie regionalne":mode==="repair"?"Naprawczy":"Nieustalony tryb";
function sourceScope(source:string,summary:Record<string,unknown>,mode:string|null){
 if(mode==="regional")return isBzpProvince(summary.province)?`Siedziba zamawiającego: ${BZP_PROVINCES[summary.province]} · ${isRegionalWindow(summary.window)?REGIONAL_WINDOWS[summary.window].label:"nieustalone okno publikacji"}`:null;
 const profile=object(summary.scanProfile),local=object(profile?.localScope);
 if(local?.label!=="Wągrowiec")return null;
 const radius=typeof local.radius==="number"&&Number.isFinite(local.radius)&&local.radius>=1&&local.radius<=60?local.radius:null;
 const codes=source==="bzp"&&Array.isArray(local.provinces)?[...new Set(local.provinces.filter(isBzpProvince))].slice(0,16).map(p=>BZP_PROVINCES[p]):source==="ted"&&Array.isArray(local.nuts)?[...new Set(local.nuts.filter((code):code is string=>typeof code==="string"&&/^PL\d{3}$/.test(code)))].slice(0,24):[];
 if(radius===null||!codes.length)return null;
 return `Wągrowiec · prefiltr dla ${radius} km · ${source==="bzp"?"województwa siedziby zamawiającego":"regiony miejsca wykonania (NUTS)"}: ${codes.join(", ")}`;
}
export function sourceHealth(source:string,configured:readonly string[],runs:readonly SourceRun[]):SourceHealth{
 let latest:SourceReading|null=null,latestDaily:SourceReading|null=null,lastSuccessfulAt:string|null=null,lastSuccessfulScope:string|null=null;
 const ordered=[...runs].sort((a,b)=>(Date.parse(b.created_at??"")||0)-(Date.parse(a.created_at??"")||0));
 for(const run of ordered){
  const summary=object(run.summary);if(!summary||!Array.isArray(summary.sources))continue;
  const matches=summary.sources.map(object).filter(x=>x?.source===source);if(!matches.length)continue;
  const v=matches[0]!;
  const at=timestamp(run.finished_at)??timestamp(run.created_at),mode=typeof summary.mode==="string"&&modes.includes(summary.mode)?summary.mode:run.run_key?.startsWith("daily:")?"daily":null;
  const scope=sourceScope(source,summary,mode);
  const status=matches.length===1&&typeof v.status==="string"&&["ok","partial","error"].includes(v.status)?v.status:"unknown";
  const reading={status,count:matches.length===1?count(v.count):null,at,mode,scope,diagnostics:matches.length>1?["Sprzeczne wpisy o stanie źródła; wynik niepotwierdzony."]:sourceDiagnostics(v.message,status)};
  if(!latest)latest=reading;
  if(!latestDaily&&mode==="daily")latestDaily=reading;
  if(!lastSuccessfulAt&&status==="ok"&&at){lastSuccessfulAt=at;lastSuccessfulScope=scope;}
 }
 return {source,configured:configured.includes(source),latest,latestDaily,lastSuccessfulAt,lastSuccessfulScope};
}
