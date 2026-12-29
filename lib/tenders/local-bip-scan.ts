import catalog from "./local-bip-catalog.json";
import type {LocalSourceScope} from "./wagrowiec-source-scope";
import {classifyTenderIndustries,type TenderIndustry} from "./industries";
import {extractWorksite} from "./worksite";
import {distanceKm,tenderScanDistance} from "./policy";
export type BipIndexLead={title:string;url:string;sourceId:string;publisher:string;industries:TenderIndustry[];location:"inside"|"borderline"|"unknown";workLocation:string|null;deadlineDate?:string;deadlineEvidence?:string;deadlineSource?:"title"|"row"};
export type BipArchiveEvidence={title:string;url:string;evidence:string};
export type BipIndexResult={sourceId:string;publisher:string;url:string;status:"checked"|"unavailable";links:number;leadCount:number;hasPlatformLink:boolean;limited:boolean;excludedNonProcurement?:number;excludedClosed?:number;excludedArchived?:number;archiveEvidence?:BipArchiveEvidence[]};
export type LocalBipRun={checkedAt:string;results:BipIndexResult[];leads:BipIndexLead[];deferred:number};
export const localBipCatalog=catalog;
const MAX_INDEX_BYTES=768*1024,MAX_LEADS_PER_INDEX=12,MAX_SOURCES=32;
const clean=(s:string)=>s.replace(/<[^>]{0,1000}>/g," ").replace(/&(?:nbsp|#160);/gi," ").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi,(_,v:string)=>{const n=v[0].toLowerCase()==="x"?parseInt(v.slice(1),16):Number(v);return n>=32&&n<=0x10ffff?String.fromCodePoint(n):" ";}).replace(/\s+/gu," ").trim();
const work=/\b(?:budow|przebudow|rozbudow|moderniz|remont|montaż|wykonani|napraw|termomoderniz|rewitaliz|przegląd|konserwacj|zagospodarowan)/iu;
const platformHost=(host:string)=>host==="platformazakupowa.pl"||host==="www.platformazakupowa.pl"||host==="ezamowienia.gov.pl"||host.endsWith(".ezamawiajacy.pl")||host.endsWith(".propublico.pl")||host==="e-propublico.pl"||host.endsWith(".e-propublico.pl");
function target(url:string,base:string){try{const u=new URL(url.replace(/&amp;/g,"&"),base),b=new URL(base);if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||u.href===b.href||u.href.length>1200)return null;if(u.hostname===b.hostname||platformHost(u.hostname))return u;return null;}catch{return null;}}
// Only clear administrative-navigation or completed-procedure labels are excluded.
// Do not infer closing date from publication year, a plan period or a bare date elsewhere.
const nonProcurement=/^(?:rejestr (?:pozwoleń na budowę|zgłoszeń budowy)|(?:procedura|karta (?:usługi|sprawy)) (?:wydania pozwolenia na budowę|zgłoszenia budowy)|informacj[ae] o (?:dokonanych zgłoszeniach|zgłoszeniu budowy)|decyzj[ae] o ustaleniu warunków zabudowy|(?:wniosek|formularz|zaświadczenie|zgłoszenie) (?:o |budow|przedsięwzięcia)|(?:gminny |projekt |projekt dokumentu )?program rewitalizacji|projekt dokumentu gminnego programu rewitalizacji|(?:obszar|komitet) rewitalizacji|rewitalizacja$|(?:deklaracja przystąpienia|konsultacje|ponowne konsultacje|uchwała|nabór przedsięwzięć) (?:do |społeczne|w sprawie|rewitalizacyjnych)|dotacja celowa|powiatowy inspektorat nadzoru budowlanego|warunki zabudowy i zagospodarowania terenu|zmiana sposobu użytkowania obiektu budowlanego|obwieszczenie (?:burmistrza|wójta|starosty) o (?:braku potrzeby|wydaniu decyzji))/iu;
// A numbered council inquiry or an environmental-decision card is not a call for offers.
// Require the document label and matching local card path, rather than a construction keyword
// or an old year alone. A genuine tender can cite either document in its title.
function clearlyAdministrativeCard(title:string,url:URL,base:string){
 if(url.hostname!==new URL(base).hostname)return false;
 const path=url.pathname;
 if(/^interpelacja\s+(?:nr\s*)?\d{1,3}\s*\/\s*20\d{2}\s*[-–:]\s*/iu.test(title)&&/^\/interpelacja-\d/iu.test(path))return true;
 const environmental=/^OŚ\.\s*6220\.\s*(\d{1,4})\.\s*(20\d{2})(?=\s|[-–:]|$)/iu.exec(title);
 const spatial=url.hostname==="bip.ryczywol.pl"?/^RIR\.\s*6733\.\s*(\d{1,4})\.\s*(20\d{2})(?=\s|[-–:]|$)/iu.exec(title):null;
 // Official Ryczywół decision cards also carry a descriptive slug after the exact
 // concatenated reference; another number, year, or procurement reference is not proof.
 const ref=environmental??spatial;
 if(!ref)return false;
 const prefix=environmental?"os6220":"rir6733";
 const exact="/"+prefix+ref[1]+ref[2];
 return path.toLowerCase()===exact+".html"||url.hostname==="bip.ryczywol.pl"&&path.toLowerCase().startsWith(exact+"-")&&/^[a-z0-9][a-z0-9-]*\.html$/i.test(path.slice(exact.length+1));
}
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
const explicitClosedCell=/^(?:status\s*:\s*)?(?:zakończon[ey]|unieważnion[ey]|rozstrzygnięt[ey]|po terminie składania ofert)$/iu;
const explicitArchiveCell=/^(?:status\s*:\s*)?(?:archiwalne|archiwum|archiwalne postępowanie)$/iu;
const datedOutcomeCell=/^(?:data (?:rozstrzygnięcia|unieważnienia|udzielenia zamówienia|wyboru najkorzystniejszej oferty|zawarcia umowy))\s*:\s*(.+)$/iu;
function pastDatedOutcome(value:string,today:string){
 const m=value.match(datedOutcomeCell);
 if(!m)return false;
 const d=labelDeadline("Termin składania ofert: "+m[1]);
 return Boolean(d&&d.date<today);
}
const hiddenMarkup=/\b(?:hidden|aria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden)\b/iu;
type IndexGroup={start:number;end:number;evidence:string};
// A bare year in the Ryczywół content is useful only when the exact same card
// is independently present in that year's proven procurement menu.
const historicalCardKey=(year:string,url:URL,title:string)=>JSON.stringify([year,url.href,title.replace(/\.$/u,"").trim()]);
// One anchor in each direct list item; no nested lists, extra controls or text.
function flatCardAnchors(inner:string):RegExpMatchArray[]|null{
 const rowPattern=/<li\b[^>]{0,1000}>([\s\S]{0,2100}?)<\/li\s*>/giu;
 const rows=[...inner.matchAll(rowPattern)],anchors=[...inner.matchAll(anchorPattern)];
 if(!rows.length||rows.length>80||rows.length!==anchors.length||inner.replace(rowPattern,"").trim())return null;
 if(rows.some(row=>[...row[1].matchAll(anchorPattern)].length!==1||row[1].replace(anchorPattern,"").trim()))return null;
 return anchors;
}
function ryczywolHistoricalContent(entry:{tag:string;bodyStart:number;attrs:string},body:string,heading:RegExpMatchArray|undefined|null,label:string,base:string,today:string,proof:Set<string>):IndexGroup[]{
 if(!proof.size||entry.tag!=="div"||heading?.[1].toLowerCase()!=="h6")return [];
 const cls=entry.attrs.match(/(?:^|\s)class\s*=\s*(?:"([^"]*)"|'([^']*)')/iu);
 const classes=(cls?.[1]??cls?.[2]??"").trim().split(/\s+/u);
 if(classes.length!==3||!["site","wysiwyg","-clearafter"].every(c=>classes.includes(c)))return [];
 const year=/^(20\d{2})\s*rok\s*:\s*$/iu.exec(label)?.[1];
 if(!year||Number(year)>Number(today.slice(0,4))-2)return [];
 // Exact visible site content: one flat list of individually identifiable links.
 // Mixed content, adjacent deadline text and multi-link list items remain uncertain.
 const list=body.slice(heading[0].length).match(/^\s*<ul\b[^>]{0,1000}>([\s\S]{0,22000}?)<\/ul\s*>\s*$/iu);
 if(!list)return [];
 if(!flatCardAnchors(list[1]))return [];
 return [...body.matchAll(anchorPattern)].flatMap(a=>{
  const url=target(a[1]??a[2],base),title=clean(a[3]);if(!url||url.hostname!==new URL(base).hostname||!proof.has(historicalCardKey(year,url,title)))return [];
  return [{start:entry.bodyStart+a.index!,end:entry.bodyStart+a.index!+a[0].length,evidence:"Treść indeksu Ryczywołu: "+year+" rok (zgodna karta w menu zamówień)"}];
 });
}
// Exact, balanced bounded group, not a document-global year or adjacent heading.
// A nested heading makes the outer label ambiguous: leave its entries reviewable.
function archiveGroups(markup:string,today:string,base:string,proof:Set<string>):IndexGroup[]{
 const result:IndexGroup[]=[],stack:{tag:string;start:number;bodyStart:number;attrs:string}[]=[];
 const year=Number(today.slice(0,4));
 const tags=/<(\/?)(section|nav|article|div|ul|ol|li|table)\b((?:"[^"]*"|'[^']*'|[^'">]){0,1600})>/giu;
 for(const tag of markup.matchAll(tags)){
  const name=tag[2].toLowerCase(),at=tag.index!;
  if(!tag[1]){if(stack.length>=80){stack.length=0;continue;}stack.push({tag:name,start:at,bodyStart:at+tag[0].length,attrs:tag[3]});continue;}
  const entry=stack.pop();
  if(!entry||entry.tag!==name){stack.length=0;continue;}
  if(at-entry.bodyStart>24000||hiddenMarkup.test(entry.attrs)||stack.some(x=>hiddenMarkup.test(x.attrs)))continue;
  const body=markup.slice(entry.bodyStart,at);
  if(hiddenMarkup.test(body))continue;
  const heading=body.match(/^\s*<(h[1-6]|legend|caption)\b[^>]*>([\s\S]{1,240}?)<\/\1\s*>/iu);
  const aria=entry.attrs.match(/(?:^|\s)aria-label\s*=\s*(?:"([^"]{1,160})"|'([^']{1,160})')/iu);
  const label=heading?clean(heading[2]):aria?clean(aria[1]??aria[2]):"";
  if(!label||/<(?:h[1-6]|legend|caption)\b|\baria-label\s*=/iu.test(body.slice(heading?.[0].length??0)))continue;
  result.push(...ryczywolHistoricalContent(entry,body,heading,label,base,today,proof));
  const archive=/^(?:archiwum(?:\s+(?:zamówień publicznych|przetargów|postępowań))?|(?:zamówienia publiczne|przetargi|postępowania)\s*[-–:]?\s*archiwum)(?:\s*[-–:]?\s*(?:rok\s+)?(20\d{2}))?$/iu.exec(label);
  const oldSection=/^(?:zamówienia publiczne|przetargi|postępowania)\s*[-–:]?\s*(?:rok\s+)?(20\d{2})$/iu.exec(label);
  // A dated procurement section is quarantined only if clearly historical (not last year).
  // An explicit archive may be current-year, but a future year is always ambiguous.
  if(!(archive&&(!archive[1]||Number(archive[1])<=year)||oldSection&&Number(oldSection[1])<=year-2))continue;
  if([...body.matchAll(anchorPattern)].length>80)continue;
  const orphanText=clean(body.replace(/<tr\b[^>]*>[\s\S]{0,12000}?<\/tr\s*>/giu," ").replace(anchorPattern," "));
  if(/(?:termin\s+(?:składania|złożenia)\s+(?:ofert|propozycji|wniosków)|oferty\s+do)/iu.test(orphanText))continue;
  result.push({start:entry.bodyStart,end:at,evidence:"Sekcja indeksu: "+label});
 }
 return result.sort((a,b)=>a.start-b.start||b.end-a.end);
}
// Ryczywół publishes historical procurement cards in duplicated nested navigation lists.
// A bare year label alone is insufficient: require its exact same-host category link
// beneath a procurement-labelled parent, then accept the same year-link in mirrored lists.
function ryczywolArchiveNavigation(markup:string,base:string,today:string):{groups:IndexGroup[];proof:Set<string>}{
 const index=new URL(base),proof=new Set<string>();
 if(index.hostname!=="bip.ryczywol.pl")return {groups:[],proof};
 const year=Number(today.slice(0,4)),stack:{tag:string;start:number;bodyStart:number;attrs:string}[]=[],candidates:{key:string;group:IndexGroup;proven:boolean}[]=[];
 const tags=/<(\/?)(li|ul|ol)\b((?:"[^"]*"|'[^']*'|[^'">]){0,1600})>/giu;
 const leadingAnchor=/^\s*<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]{1,600}?)<\/a>\s*<(?:ul|ol)\b/iu;
 for(const tag of markup.matchAll(tags)){
  const name=tag[2].toLowerCase(),at=tag.index!;
  if(!tag[1]){if(stack.length>=80){stack.length=0;continue;}stack.push({tag:name,start:at,bodyStart:at+tag[0].length,attrs:tag[3]});continue;}
  const entry=stack.pop();if(!entry||entry.tag!==name){stack.length=0;continue;}
  if(name!=="li"||at-entry.bodyStart>24000||hiddenMarkup.test(entry.attrs)||stack.some(x=>hiddenMarkup.test(x.attrs)))continue;
  const body=markup.slice(entry.bodyStart,at),head=body.match(leadingAnchor);if(!head||hiddenMarkup.test(body))continue;
  const label=clean(head[3]),m=/^(20\d{2})\s+rok$/iu.exec(label);if(!m||Number(m[1])>year-2)continue;
  const url=target(head[1]??head[2],base);if(!url||url.hostname!==new URL(base).hostname||!new RegExp(`^/(?:\\d+-)?${m[1]}-?rok\\.html$`,"i").test(url.pathname))continue;
  if([...body.matchAll(anchorPattern)].length>80)continue;
  const orphan=clean(body.replace(anchorPattern," "));if(/(?:termin\s+(?:składania|złożenia)\s+(?:ofert|propozycji|wniosków)|oferty\s+do)/iu.test(orphan))continue;
  const parent=stack.at(-2),list=stack.at(-1),parentHead=parent?.tag==="li"&&(list?.tag==="ul"||list?.tag==="ol")?markup.slice(parent.bodyStart,entry.start).match(leadingAnchor):null;
  let parentUrl:URL|null=null;try{if(parentHead)parentUrl=new URL((parentHead[1]??parentHead[2]).replace(/&amp;/g,"&"),base);}catch{/* Malformed parent link is not evidence. */}
  const proven=parentHead&&parentUrl?.protocol==="https:"&&!parentUrl.username&&!parentUrl.password&&!parentUrl.port&&!parentUrl.hash&&parentUrl.hostname===url.hostname&&(/^(?:przetargi|zamówienia publiczne poniżej 170 000 zł)$/iu.test(clean(parentHead[3])))&&["/przetargi.html","/zamowienia-publiczne-ponizej-30-tys-euro.html"].includes(parentUrl.pathname);
  candidates.push({key:url.href,group:{start:entry.bodyStart+head[0].length,end:at,evidence:"Menu zamówień Ryczywołu: "+label},proven:Boolean(proven)});
  // Only cards under the same exact Przetargi index constitute content proof.
  // Mirrored menus or the distinct low-value procurement menu cannot prove it.
  if(proven&&index.pathname==="/przetargi.html"&&parentUrl?.href===index.href){
   const flat=body.slice(head[0].length).match(/^[^>]{0,1000}>([\s\S]{0,22000}?)<\/(ul|ol)\s*>\s*$/iu);
   if(flat&&head[0].toLowerCase().endsWith("<"+flat[2].toLowerCase()))for(const a of flatCardAnchors(flat[1])??[]){
    const card=target(a[1]??a[2],base);if(card&&card.hostname===index.hostname)proof.add(historicalCardKey(m[1],card,clean(a[3])));
   }
  }
 }
 const confirmed=new Set(candidates.filter(c=>c.proven).map(c=>c.key));return {groups:candidates.filter(c=>confirmed.has(c.key)).map(c=>c.group),proof};
}
type IndexRowEvidence={start:number;end:number;closed:boolean;archive:string|null;deadline:{date:string;evidence:string}|null;ambiguous:boolean};
// Same bounded, single-link table row only. Never transfer an adjacent row's date or status.
// Rows with multiple links, hidden markup or ambiguous dates cannot exclude a candidate.
function rowEvidence(markup:string,today:string):IndexRowEvidence[]{
 const rows:IndexRowEvidence[]=[];
 for(const m of markup.matchAll(/<tr\b([^>]{0,1000})>([\s\S]{0,12000}?)<\/tr\s*>/giu)){
  const body=m[2];
  if(/<tr\b|<table\b/iu.test(body)||hiddenMarkup.test(m[1]+body)){rows.push({start:m.index!,end:m.index!+m[0].length,closed:false,archive:null,deadline:null,ambiguous:true});continue;}
  const anchors=[...body.matchAll(anchorPattern)];
  if(anchors.length!==1){rows.push({start:m.index!,end:m.index!+m[0].length,closed:false,archive:null,deadline:null,ambiguous:true});continue;}
  const cells=[...body.matchAll(/<td\b[^>]*>([\s\S]{0,4000}?)<\/td\s*>/giu)].filter(c=>!/<a\b/iu.test(c[1])).map(c=>clean(c[1]));
  const deadlineTexts=cells.filter(c=>/(?:termin\s+(?:składania|złożenia)\s+(?:ofert|propozycji|wniosków)|oferty\s+do)/iu.test(c));
  const deadline=deadlineTexts.length===1?labelDeadline(deadlineTexts[0]):null;
  rows.push({start:m.index!,end:m.index!+m[0].length,closed:cells.some(c=>explicitClosedCell.test(c)||pastDatedOutcome(c,today)),archive:cells.find(c=>explicitArchiveCell.test(c))??null,deadline,ambiguous:deadlineTexts.length>0&&!deadline});
 }
 return rows;
}
export function parseLocalBipIndex(html:string,source:{id:string;name:string;procurementUrl:string},scope:LocalSourceScope,now=new Date()){
 // Only visible anchor labels. No script, contact, attachment content or external card fetch.
 const markup=html.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,"");
 const links=new Set<string>(),leads=new Map<string,BipIndexLead>(),archived=new Map<string,BipArchiveEvidence>();let hasPlatformLink=false,limited=false,excludedNonProcurement=0,excludedClosed=0;
 const today=localDay(now),rows=rowEvidence(markup,today),navigation=ryczywolArchiveNavigation(markup,source.procurementUrl,today),groups=[...archiveGroups(markup,today,source.procurementUrl,navigation.proof),...navigation.groups].sort((a,b)=>a.start-b.start||b.end-a.end);let rowIndex=0,groupIndex=0;let activeGroups:IndexGroup[]=[];
 for(const a of markup.matchAll(anchorPattern)){
  while(rowIndex<rows.length&&rows[rowIndex].end<=a.index!)rowIndex++;
  const row=rows[rowIndex]?.start<=a.index!&&a.index!<rows[rowIndex].end?rows[rowIndex]:undefined;
  const u=target(a[1]??a[2],source.procurementUrl);if(!u)continue;
  if(platformHost(u.hostname))hasPlatformLink=true;
  const title=clean(a[3]);if(nonProcurement.test(title)||clearlyAdministrativeCard(title,u,source.procurementUrl)){excludedNonProcurement++;continue;}
  while(groupIndex<groups.length&&groups[groupIndex].start<=a.index!)activeGroups.push(groups[groupIndex++]);
  activeGroups=activeGroups.filter(g=>g.end>a.index!);
  const titleDeadline=labelDeadline(title),rowDeadline=row?.deadline;
  const conflict=Boolean(row?.ambiguous||titleDeadline&&rowDeadline&&titleDeadline.date!==rowDeadline.date);
  const deadline=conflict?null:titleDeadline??rowDeadline;
  // Even malformed/multiple explicitly labelled deadlines cannot justify exclusion from archive or closed status.
  const ambiguousTitle=/(?:termin\s+(?:składania|złożenia)\s+(?:ofert|propozycji|wniosków)|oferty\s+do)/iu.test(title)&&!titleDeadline;
  const protectedEntry=conflict||ambiguousTitle||Boolean(deadline&&deadline.date>=today);
  const archiveTitle=/^archiwalne postępowanie\b/iu.test(title);
  if(!protectedEntry&&!archiveTitle&&(closedLabel.test(title)||/\bOGŁOSZENIE O ZAMIARZE ZAWARCIA UMOWY\b/iu.test(title)||row?.closed||deadline&&deadline.date<today)){excludedClosed++;continue;}
  if(title.length<12||title.length>350||!work.test(title)||/^(?:zamówienia publiczne|plan postępowań|przetargi|informacja z otwarcia|wynik postępowania|ogłoszenie o wyniku|archiwum|dokumentacja|pobierz|załącznik)\b/iu.test(title)||/\.(?:pdf|zip|docx?|xlsx?|rar)(?:$|\?)/iu.test(u.pathname))continue;
  const archiveReason=archiveTitle?"Tytuł: archiwalne postępowanie":row?.archive?"Wiersz indeksu: "+row.archive:activeGroups.at(-1)?.evidence;
  if(!protectedEntry&&archiveReason){archived.set(u.href,{title,url:u.href,evidence:archiveReason});continue;}
  const deadlineSource=titleDeadline?"title" as const:"row" as const;
  links.add(u.href);const industries=classifyTenderIndustries({title});if(!industries.length)continue;
  const w=extractWorksite({title}),d=w.location_review_status==="located"&&Number.isFinite(w.latitude)&&Number.isFinite(w.longitude)?distanceKm(52.808,17.199,w.latitude!,w.longitude!):null;
  const bucket=tenderScanDistance(d,scope.radius,w.location_accuracy_km??null);
  if(bucket==="outside")continue;

  if(!leads.has(u.href))leads.set(u.href,{title,url:u.href,sourceId:source.id,publisher:source.name,industries,location:bucket as BipIndexLead["location"],workLocation:w.work_location??null,...(deadline?{deadlineDate:deadline.date,deadlineEvidence:deadline.evidence,deadlineSource}:{})});
 }
 const ranked=[...leads.values()].sort((a,b)=>Number(Boolean(b.deadlineDate))-Number(Boolean(a.deadlineDate))||Number(b.location==="inside")-Number(a.location==="inside")||a.title.localeCompare(b.title,"pl")||a.url.localeCompare(b.url));
 limited=ranked.length>MAX_LEADS_PER_INDEX;
 for(const url of leads.keys())archived.delete(url);
 return {links:links.size,leads:ranked.slice(0,MAX_LEADS_PER_INDEX),hasPlatformLink,limited,excludedNonProcurement,excludedClosed,excludedArchived:archived.size,archiveEvidence:[...archived.values()].slice(0,12)};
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
 for(let i=0;i<selected.length;i+=6){const batch=await Promise.all(selected.slice(i,i+6).map(async source=>{try{const parsed=parseLocalBipIndex(await boundedHtml(source.procurementUrl,fetcher),source,scope,now);return {result:{sourceId:source.id,publisher:source.name,url:source.procurementUrl,status:"checked" as const,links:parsed.links,leadCount:parsed.leads.length,hasPlatformLink:parsed.hasPlatformLink,limited:parsed.limited,excludedNonProcurement:parsed.excludedNonProcurement,excludedClosed:parsed.excludedClosed,excludedArchived:parsed.excludedArchived,archiveEvidence:parsed.archiveEvidence},leads:parsed.leads};}catch{return {result:{sourceId:source.id,publisher:source.name,url:source.procurementUrl,status:"unavailable" as const,links:0,leadCount:0,hasPlatformLink:false,limited:false},leads:[]};}}));for(const row of batch){results.push(row.result);for(const n of row.leads)if(!leads.has(n.url))leads.set(n.url,n);}}
 return {checkedAt:now.toISOString(),results,leads:[...leads.values()].sort((a,b)=>Number(b.location==="inside")-Number(a.location==="inside")||a.title.localeCompare(b.title,"pl")),deferred:Math.max(0,all.length-selected.length)};
}
