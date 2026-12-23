import catalog from "./local-bip-catalog.json";
import type {LocalSourceScope} from "./wagrowiec-source-scope";
import {classifyTenderIndustries,type TenderIndustry} from "./industries";
import {extractWorksite} from "./worksite";
import {distanceKm,tenderScanDistance} from "./policy";
export type BipIndexLead={title:string;url:string;sourceId:string;publisher:string;industries:TenderIndustry[];location:"inside"|"borderline"|"unknown";workLocation:string|null};
export type BipIndexResult={sourceId:string;publisher:string;url:string;status:"checked"|"unavailable";links:number;leadCount:number;hasPlatformLink:boolean;limited:boolean};
export type LocalBipRun={checkedAt:string;results:BipIndexResult[];leads:BipIndexLead[];deferred:number};
export const localBipCatalog=catalog;
const MAX_INDEX_BYTES=768*1024,MAX_LEADS_PER_INDEX=12,MAX_SOURCES=32;
const clean=(s:string)=>s.replace(/<[^>]{0,1000}>/g," ").replace(/&(?:nbsp|#160);/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi,(_,v:string)=>{const n=v[0].toLowerCase()==="x"?parseInt(v.slice(1),16):Number(v);return n>=32&&n<=0x10ffff?String.fromCodePoint(n):" ";}).replace(/\s+/gu," ").trim();
const work=/\b(?:budow|przebudow|rozbudow|moderniz|remont|montaż|wykonani|napraw|termomoderniz|rewitaliz|przegląd|konserwacj|zagospodarowan)/iu;
const platformHost=(host:string)=>host==="platformazakupowa.pl"||host==="www.platformazakupowa.pl"||host==="ezamowienia.gov.pl"||host.endsWith(".ezamawiajacy.pl")||host.endsWith(".propublico.pl")||host==="e-propublico.pl"||host.endsWith(".e-propublico.pl");
function target(url:string,base:string){try{const u=new URL(url.replace(/&amp;/g,"&"),base),b=new URL(base);if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||u.href===b.href||u.href.length>1200)return null;if(u.hostname===b.hostname||platformHost(u.hostname))return u;return null;}catch{return null;}}
export function parseLocalBipIndex(html:string,source:{id:string;name:string;procurementUrl:string},scope:LocalSourceScope){
 // Only visible anchor labels. No script, contact, attachment content or external card fetch.
 const markup=html.replace(/<!--[\s\S]*?-->|<(?:script|style|template|noscript)\b[^>]*>[\s\S]*?<\/(?:script|style|template|noscript)>/gi,"");
 const links=new Set<string>(),leads=new Map<string,BipIndexLead>();let hasPlatformLink=false,limited=false;
 for(const a of markup.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]{0,1800}?)<\/a>/giu)){
  const u=target(a[1]??a[2],source.procurementUrl);if(!u)continue;
  if(platformHost(u.hostname))hasPlatformLink=true;
  const title=clean(a[3]);if(title.length<12||title.length>350||!work.test(title)||/^(?:zamówienia publiczne|plan postępowań|przetargi|informacja z otwarcia|wynik postępowania|ogłoszenie o wyniku|archiwum|dokumentacja|pobierz|załącznik)\b/iu.test(title)||/\.(?:pdf|zip|docx?|xlsx?|rar)(?:$|\?)/iu.test(u.pathname))continue;
  links.add(u.href);const industries=classifyTenderIndustries({title});if(!industries.length)continue;
  const w=extractWorksite({title}),d=w.location_review_status==="located"&&Number.isFinite(w.latitude)&&Number.isFinite(w.longitude)?distanceKm(52.808,17.199,w.latitude!,w.longitude!):null;
  const bucket=tenderScanDistance(d,scope.radius,w.location_accuracy_km??null);
  if(bucket==="outside")continue;
  if(leads.size>=MAX_LEADS_PER_INDEX){limited=true;continue;}
  if(!leads.has(u.href))leads.set(u.href,{title,url:u.href,sourceId:source.id,publisher:source.name,industries,location:bucket as BipIndexLead["location"],workLocation:w.work_location??null});
 }
 return {links:links.size,leads:[...leads.values()],hasPlatformLink,limited};
}
async function boundedHtml(url:string,fetcher:typeof fetch){
 const signal=AbortSignal.timeout(7000),r=await fetcher(url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{Accept:"text/html","User-Agent":"TenderLoop official BIP index monitoring"},signal});
 const length=r.headers.get("content-length");if(!r.ok||r.redirected||r.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="text/html"||!r.body||(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_INDEX_BYTES))){await r.body?.cancel();throw Error("index unavailable");}
 const reader=r.body.getReader(),parts:Uint8Array[]=[];let total=0;try{for(;;){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_INDEX_BYTES){await reader.cancel();throw Error("index too large");}parts.push(value);}}finally{reader.releaseLock();}
 return Buffer.concat(parts,total).toString("utf8");
}
export function localBipSources(scope:LocalSourceScope){const counties=new Set(scope.countyCodes);const areas=catalog.exactBoundary.areas as Record<string,{minDistanceKm:number}>;return catalog.authorities.filter(a=>{const code=String(a.serviceTerc??"");return a.verificationStatus==="verified-index"&&a.procurementUrl&&counties.has(code.slice(0,4))&&(code.length===4||areas[code]?.minDistanceKm<=scope.radius+0.25);}).map(a=>({id:a.id,name:a.name,procurementUrl:a.procurementUrl!}));}
export async function scanLocalBipIndexes(scope:LocalSourceScope,now:Date,fetcher:typeof fetch=fetch):Promise<LocalBipRun>{
 const all=localBipSources(scope).sort((a,b)=>a.id.localeCompare(b.id));
 // A deterministic daily rotation prevents permanent starvation when the catalogue grows.
 const day=Math.floor((now.valueOf()+3600000)/86400000),rotation=all.length>MAX_SOURCES?(day*MAX_SOURCES)%all.length:0;
 const selected=[...all.slice(rotation),...all.slice(0,rotation)].slice(0,MAX_SOURCES),results:BipIndexResult[]=[],leads=new Map<string,BipIndexLead>();
 for(let i=0;i<selected.length;i+=6){const batch=await Promise.all(selected.slice(i,i+6).map(async source=>{try{const parsed=parseLocalBipIndex(await boundedHtml(source.procurementUrl,fetcher),source,scope);return {result:{sourceId:source.id,publisher:source.name,url:source.procurementUrl,status:"checked" as const,links:parsed.links,leadCount:parsed.leads.length,hasPlatformLink:parsed.hasPlatformLink,limited:parsed.limited},leads:parsed.leads};}catch{return {result:{sourceId:source.id,publisher:source.name,url:source.procurementUrl,status:"unavailable" as const,links:0,leadCount:0,hasPlatformLink:false,limited:false},leads:[]};}}));for(const row of batch){results.push(row.result);for(const n of row.leads)if(!leads.has(n.url))leads.set(n.url,n);}}
 return {checkedAt:now.toISOString(),results,leads:[...leads.values()].sort((a,b)=>Number(b.location==="inside")-Number(a.location==="inside")||a.title.localeCompare(b.title,"pl")),deferred:Math.max(0,all.length-selected.length)};
}
