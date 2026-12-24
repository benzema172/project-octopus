import catalog from "./local-bip-catalog.json";
import type {LocalSourceScope} from "./wagrowiec-source-scope";
import {classifyTenderIndustries,type TenderIndustry} from "./industries";
import {extractWorksite} from "./worksite";
import {distanceKm,tenderScanDistance} from "./policy";
export type BipIndexLead={title:string;url:string;sourceId:string;publisher:string;industries:TenderIndustry[];location:"inside"|"borderline"|"unknown";workLocation:string|null;deadlineDate?:string;deadlineEvidence?:string;deadlineSource?:"title"|"row"};
export type BipIndexResult={sourceId:string;publisher:string;url:string;status:"checked"|"unavailable";links:number;leadCount:number;hasPlatformLink:boolean;limited:boolean;excludedNonProcurement?:number;excludedClosed?:number};
export type LocalBipRun={checkedAt:string;results:BipIndexResult[];leads:BipIndexLead[];deferred:number};
export const localBipCatalog=catalog;
const MAX_INDEX_BYTES=768*1024,MAX_LEADS_PER_INDEX=12,MAX_SOURCES=32;
const clean=(s:string)=>s.replace(/<[^>]{0,1000}>/g," ").replace(/&(?:nbsp|#160);/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi,(_,v:string)=>{const n=v[0].toLowerCase()==="x"?parseInt(v.slice(1),16):Number(v);return n>=32&&n<=0x10ffff?String.fromCodePoint(n):" ";}).replace(/\s+/gu," ").trim();
const work=/\b(?:budow|przebudow|rozbudow|moderniz|remont|montaż|wykonani|napraw|termomoderniz|rewitaliz|przegląd|konserwacj|zagospodarowan)/iu;
const platformHost=(host:string)=>host==="platformazakupowa.pl"||host==="www.platformazakupowa.pl"||host==="ezamowienia.gov.pl"||host.endsWith(".ezamawiajacy.pl")||host.endsWith(".propublico.pl")||host==="e-propublico.pl"||host.endsWith(".e-propublico.pl");
function target(url:string,base:string){try{const u=new URL(url.replace(/&amp;/g,"&"),base),b=new URL(base);if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||u.href===b.href||u.href.length>1200)return null;if(u.hostname===b.hostname||platformHost(u.hostname))return u;return null;}catch{return null;}}
// Only clear administrative-navigation or completed-procedure labels are excluded.
// Do not infer closing date from publication year, a plan period or a bare date elsewhere.
const nonProcurement=/^(?:informacj[ae] o (?:dokonanych zgłoszeniach|zgłoszeniu budowy)|decyzj[ae] o ustaleniu warunków zabudowy|(?:wniosek|formularz|zaświadczenie|zgłoszenie) (?:o |budow|przedsięwzięcia)|(?:gminny |projekt |projekt dokumentu )?program rewitalizacji|projekt dokumentu gminnego programu rewitalizacji|(?:obszar|komitet) rewitalizacji|rewitalizacja$|(?:deklaracja przystąpienia|konsultacje|ponowne konsultacje|uchwała|nabór przedsięwzięć) (?:do |społeczne|w sprawie|rewitalizacyjnych)|dotacja celowa|powiatowy inspektorat nadzoru budowlanego|warunki zabudowy i zagospodarowania terenu|zmiana sposobu użytkowania obiektu budowlanego|obwieszczenie (?:burmistrza|wójta|starosty) o (?:braku potrzeby|wydaniu decyzji))/iu;
const closedLabel=/^(?:informacja z (?:otwarcia|wyboru)|informacja o (?:wyborze|unieważnieniu)|wynik(?:i)? postępowania|ogłoszenie o (?:wyniku|udzieleniu zamówienia|zamiarze zawarcia umowy)|(?:zakończone|unieważnione|archiwalne) postępowanie)\b/iu;
function localDay(now:Date){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
function labelDeadline(title:string):{date:string;evidence:string}|null{
  // Ambiguous multiple dates, invalid dates and times without a date remain unknown.
  const months=["stycznia","lutego","marca","kwietnia","maja","czerwca","lipca","sierpnia","września","października","listopada","grudnia"];
  const matches=[...title.matchAll(/(?:termin\s+(?:składania|złożenia)\s+(?:ofert|propozycji(?:\s+cenowych)?|wniosków)|oferty\s+do)\s*[:–-]?\s*(\d{1,2})(?:[.\/-](\d{1,2})[.\/-]|\s+(stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia)\s+)(20\d{2})(?!\d)/giu)];
  if(matches.length!==1)return null;
  const [whole,d,numericMonth,wordMonth,y]=matches[0],m=numericMonth?Number(numericMonth):months.indexOf(wordMonth.toLocaleLowerCase("pl"))+1,value=new Date(Date.UTC(Number(y),m-1,Number(d)));
  if(value.getUTCFullYear()!==Number(y)||value.getUTCMonth()!==Number(m)-1||value.getUTCDate()!==Number(d))return null;
  return {date:value.toISOString().slice(0,10),evidence:whole};
}
const anchorPattern=/<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]{0,1800}?)<\/a>/giu;
const explicitClosedCell=/^(?:status\s*:\s*)?(?:zakończon[ey]|unieważnion[ey]|rozstrzygnięt[ey]|archiwalne|po terminie składania ofert)$/iu;
type IndexRowEvidence={start:number;end:number;closed:boolean;deadline:{date:string;evidence:string}|null;ambiguous:boolean};
// Same bounded, single-link table row only. Never transfer an adjacent row's date or status.
// Rows with multiple links, hidden markup or ambiguous dates cannot exclude a candidate.
function rowEvidence(markup:string):IndexRowEvidence[]{
 const rows:IndexRowEvidence[]=[];
 for(const m of markup.matchAll(/<tr\b([^>]{0,1000})>([\s\S]{0,12000}?)<\/tr\s*>/giu)){
  const body=m[2];
  if(/<tr\b|<table\b/iu.test(body)||/\b(?:hidden|aria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden)\b/iu.test(m[1]+body))continue;
  const anchors=[...body.matchAll(anchorPattern)];
  if(anchors.length!==1)continue;
  const cells=[...body.matchAll(/<td\b[^>]*>([\s\S]{0,4000}?)<\/td\s*>/giu)].filter(c=>!/<a\b/iu.test(c[1])).map(c=>clean(c[1]));
  const deadlineTexts=cells.filter(c=>/(?:termin\s+(?:składania|złożenia)\s+(?:ofert|propozycji|wniosków)|oferty\s+do)/iu.test(c));
  const deadline=deadlineTexts.length===1?labelDeadline(deadlineTexts[0]):null;
  rows.push({start:m.index!,end:m.index!+m[0].length,closed:cells.some(c=>explicitClosedCell.test(c)),deadline,ambiguous:deadlineTexts.length>0&&!deadline});
 }
 return rows;
}
export function parseLocalBipIndex(html:string,source:{id:string;name:string;procurementUrl:string},scope:LocalSourceScope,now=new Date()){
 // Only visible anchor labels. No script, contact, attachment content or external card fetch.
 const markup=html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,"");
 const links=new Set<string>(),leads=new Map<string,BipIndexLead>();let hasPlatformLink=false,limited=false,excludedNonProcurement=0,excludedClosed=0;
 const rows=rowEvidence(markup),today=localDay(now);let rowIndex=0;
 for(const a of markup.matchAll(anchorPattern)){
  while(rowIndex<rows.length&&rows[rowIndex].end<=a.index!)rowIndex++;
  const row=rows[rowIndex]?.start<=a.index!&&a.index!<rows[rowIndex].end?rows[rowIndex]:undefined;
  const u=target(a[1]??a[2],source.procurementUrl);if(!u)continue;
  if(platformHost(u.hostname))hasPlatformLink=true;
  const title=clean(a[3]);if(nonProcurement.test(title)){excludedNonProcurement++;continue;}if(closedLabel.test(title)||/\bOGŁOSZENIE O ZAMIARZE ZAWARCIA UMOWY\b/iu.test(title)){excludedClosed++;continue;}const titleDeadline=labelDeadline(title),rowDeadline=row?.deadline;const conflict=Boolean(row?.ambiguous||titleDeadline&&rowDeadline&&titleDeadline.date!==rowDeadline.date);const deadline=conflict?null:titleDeadline??rowDeadline;const deadlineSource=titleDeadline?"title" as const:"row" as const;if(row?.closed&&!conflict||deadline&&deadline.date<today){excludedClosed++;continue;}if(title.length<12||title.length>350||!work.test(title)||/^(?:zamówienia publiczne|plan postępowań|przetargi|informacja z otwarcia|wynik postępowania|ogłoszenie o wyniku|archiwum|dokumentacja|pobierz|załącznik)\b/iu.test(title)||/\.(?:pdf|zip|docx?|xlsx?|rar)(?:$|\?)/iu.test(u.pathname))continue;
  links.add(u.href);const industries=classifyTenderIndustries({title});if(!industries.length)continue;
  const w=extractWorksite({title}),d=w.location_review_status==="located"&&Number.isFinite(w.latitude)&&Number.isFinite(w.longitude)?distanceKm(52.808,17.199,w.latitude!,w.longitude!):null;
  const bucket=tenderScanDistance(d,scope.radius,w.location_accuracy_km??null);
  if(bucket==="outside")continue;

  if(!leads.has(u.href))leads.set(u.href,{title,url:u.href,sourceId:source.id,publisher:source.name,industries,location:bucket as BipIndexLead["location"],workLocation:w.work_location??null,...(deadline?{deadlineDate:deadline.date,deadlineEvidence:deadline.evidence,deadlineSource}:{})});
 }
 const ranked=[...leads.values()].sort((a,b)=>Number(Boolean(b.deadlineDate))-Number(Boolean(a.deadlineDate))||Number(b.location==="inside")-Number(a.location==="inside")||a.title.localeCompare(b.title,"pl")||a.url.localeCompare(b.url));
 limited=ranked.length>MAX_LEADS_PER_INDEX;
 return {links:links.size,leads:ranked.slice(0,MAX_LEADS_PER_INDEX),hasPlatformLink,limited,excludedNonProcurement,excludedClosed};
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
 for(let i=0;i<selected.length;i+=6){const batch=await Promise.all(selected.slice(i,i+6).map(async source=>{try{const parsed=parseLocalBipIndex(await boundedHtml(source.procurementUrl,fetcher),source,scope,now);return {result:{sourceId:source.id,publisher:source.name,url:source.procurementUrl,status:"checked" as const,links:parsed.links,leadCount:parsed.leads.length,hasPlatformLink:parsed.hasPlatformLink,limited:parsed.limited,excludedNonProcurement:parsed.excludedNonProcurement,excludedClosed:parsed.excludedClosed},leads:parsed.leads};}catch{return {result:{sourceId:source.id,publisher:source.name,url:source.procurementUrl,status:"unavailable" as const,links:0,leadCount:0,hasPlatformLink:false,limited:false},leads:[]};}}));for(const row of batch){results.push(row.result);for(const n of row.leads)if(!leads.has(n.url))leads.set(n.url,n);}}
 return {checkedAt:now.toISOString(),results,leads:[...leads.values()].sort((a,b)=>Number(b.location==="inside")-Number(a.location==="inside")||a.title.localeCompare(b.title,"pl")),deferred:Math.max(0,all.length-selected.length)};
}
