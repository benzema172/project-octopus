import {CHAT_MAX_DOCUMENT_CHARS} from "./document-chat";
import {dateContextLines} from "./date-context";
import {currentFactSeries,FACT_DOCUMENT_SERIES_LIMIT,type FactDocument} from "./document-series";
import {collectLocalDocumentPassages,type LocalDocumentPassage} from "./local-document-semantic";
import {classifyScopeQuote} from "./pfu-preflight";
import {INDUSTRY_CATALOG,type TenderIndustry} from "./industries";

import {SCOPE_AGENT_LIMIT,SCOPE_AGENT_SCAN_LIMIT,type ScopeAgentEvidence,type ScopeAgentKind,type ScopeAgentResult,type ScopeRole} from "./scope-agent-types";
export type {ScopeAgentResult} from "./scope-agent-types";

const fold=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const normalized=(s:string)=>fold(s).replace(/\s+/gu," ").trim();
export function scopeDocumentRole(title:string):ScopeRole{
 const n=fold(title).replace(/[^a-z0-9]+/gu," ").trim();
 if(/\b(?:projekt\s+umow\w*|wzor\s+umow\w*|umow\w*|warunki kontrakt\w*)\b/u.test(n))return "contract";
 if(/\b(?:wyjasnien\w*|odpowiedz\w*|zmian\w*\s+(?:swz|opz|pfu)|modyfikacj\w*|korekt\w*)\b/u.test(n))return "clarification";
 if(/\b(?:przedmiar\w*|kosztorys\w*|obmiar\w*|boq)\b/u.test(n))return "boq";
 if(/^st\s+\d+\b/u.test(n)||/\b(?:stwi(?:or|orb)\w*|specyfikacj\w* techniczn\w*)\b/u.test(n))return "specification";
 if(/\b(?:opz|pfu|opis przedmiotu zamowienia|program funkcjonalno[\s-]*uzytkow\w*)\b/u.test(n))return "opz";
 if(/\b(?:swz|specyfikacj\w* warunkow zamowienia)\b/u.test(n))return "swz";
 if(/\b(?:projekt\w*|rys\w*|rzut\w*|pzt|schemat\w*|dokumentacj\w* techniczn\w*|opis techniczn\w*)\b/u.test(n))return "design";
 if(/\b(?:ogloszen\w*|bzp|ted)\b/u.test(n))return "notice";
 return "other";
}
function documentRole(d:FactDocument):{role:ScopeRole;roleBasis:"title"|"header"|"unidentified"}{
 const title=scopeDocumentRole(d.title);if(title!=="other")return {role:title,roleBasis:"title"};
 const header=d.content_excerpt?.slice(0,600).split(/\r?\n/u).map(s=>s.trim()).find(s=>s&&!s.startsWith("["))??"";
 // Only a clear heading, not a random body mention of a project or SWZ.
 if(/^(?:swz\b|specyfikacja warunków zamówienia|opis przedmiotu zamówienia|opz\b|pfu\b|program funkcjonalno|przedmiar\b|stwi|specyfikacja techniczna|projekt (?:budowlany|wykonawczy|techniczny|umowy)|wyjaśnienia|odpowiedzi na pytania)/iu.test(header)){
   const role=scopeDocumentRole(header);if(role!=="other")return {role,roleBasis:"header"};
 }
 return {role:"other",roleBasis:"unidentified"};
}
const work=/\b(?:wykonan\w*|wykonac|wykona\w*|budow\w*|wybudow\w*|przebudow\w*|rozbudow\w*|moderniz\w*|remont\w*|montaz\w*|demontaz\w*|zamontow\w*|wymian\w*|ulozen\w*|ukladan\w*|odtworzen\w*|rozebran\w*|rozbiork\w*|zabezpieczen\w*|robot\w*)\b/u;
const designSupply=/\b(?:projektowan\w*|zaprojektow\w*|opracowan\w* dokumentacj\w*|sporzadzen\w* projekt\w*|wykonan\w* dokumentacj\w*|dostaw\w*|zakup\w*|nadzor\w*)\b/u;
const actualExecution=/\b(?:montaz\w*|demontaz\w*|zamontow\w*|wybudow\w*|wykonan\w* robot\w*|realizacj\w* robot\w*|przebudow\w*|wymian\w*)\b/u;
const context=/\b(?:warun\w* udzialu|referencj\w*|doswiadczen\w*|wykaz\w* robot\w*|kryteri\w* oceny|kwalifikacj\w*|w ciagu ostatnich|w okresie ostatnich|w ostatnich \d+ lat|zrealizowan\w* zamowien\w*|wykonal co najmniej|przykladow\w*|dotychczas\w*|historyczn\w*)\b/u;
const excluding=/\b(?:poza zakresem|nie (?:obejmuje|obowiazuje|przewiduje|nalezy|wykonuje|wchodzi|dotyczy|wymaga|bedzie wykonywan\w*)|wyklucz\w*|wylacz\w* z zakresu|wylaczon\w*|bez (?:montaz\w*|robot\w*|wykop\w*|wykonan\w*|dostaw\w*)|odrebn\w* postepowan\w*|odstepuje sie od|rezygnuje sie z)\b/u;
const scopeTerms=/\b(?:wodociag\w*|kanaliz\w*|hydrant\w*|przepomp\w*|odwodni\w*|elektry\w*|rozdziel\w*|oswietl\w*|wentyl\w*|klimatyz\w*|ogrzew\w*|swiatlow\w*|teletechn\w*|fundament\w*|dach\w*|elewacj\w*|strop\w*|boisk\w*|chodnik\w*|jezdn\w*|kostk\w*|wykop\w*|budyn\w*|pomieszczen\w*|drog\w*)\b/u;
const designTitleOnly=/^(?:projekt\w*|opracowan\w* projekt\w*|wykonan\w* projekt\w*|sporzadzen\w* projekt\w*) (?:budow\w*|przebudow\w*|moderniz\w*|remont\w*|rozbudow\w*|wykonawcz\w*|techniczn\w*)\b/u;
const designAndWorks=/\b(?:projekt\w*|dokumentacj\w*|zaprojektow\w*) (?:i|wraz z) (?:wykon\w* robot\w*|budow\w*|wybudow\w*|montaz\w*)\b/u;
const boilerplate=/\b(?:ogoln\w* wymagani\w*|obowiazujac\w* przepis\w*|przestrzegani\w* przepis\w*|zasad\w* bhp|warunki wykonania i odbioru|zgodnie z przepisami|zgodnie z normami)\b/u;
const explicitScope=/\b(?:zakres (?:robot|zamowienia|prac) (?:obejmuje|stanowi|przewiduje)|przedmiot zamowienia (?:obejmuje|jest|stanowi)|nalezy (?:wykonac|zamontowac|rozebrac))\b/u;
const generic=/^(?:przedmiot\w* zamowienia\s*[:–-]?\s*)?(?:wykonanie robot budowlanych|roboty budowlane|wykonanie prac|prace budowlane|zakres robot)\s*[.!:]?$/u;
const boqRow=/\d[\d.,\s]*\s*(?:m[²³23]|m[.]?b\.?|szt\.?|kpl\.?|t\b|kg\b|ha\b|r-g\b)\s*(?:\d|$)|\b(?:m[²³23]|szt\.?|kpl\.?|kg\b|ha\b|r-g\b)\s*\d[\d.,]*/u;
const headerContext=/\b(?:warunki udzialu|wykaz robot|referencje|doswiadczenie|roboty wylaczone|poza zakresem|zakres nie obejmuje|zakres wykluczony)\b/u;
function contextHeading(raw:string,offset:number){
 // A nearby explicit heading is proof only for immediately following list items.
 const lines=raw.slice(Math.max(0,offset-700),offset).split(/\r?\n/u);
 const current=lines.pop()??"";
 if(current.trim()&&!/^\s*(?:\d+[.)]|[-–•])\s*$/u.test(current))return false;
 for(let i=lines.length-1;i>=Math.max(0,lines.length-8);i--){
  const l=lines[i].trim();if(!l)break;
  if(headerContext.test(fold(l))&&(/:\s*$/.test(l)||l.length<=100&&!work.test(fold(l))))return true;
  if(/:\s*$/.test(l))return false;
  if(!/^(?:\d+[.)]|[-–•])\s*/u.test(l))break;
 }return false;
}
function exactQuotes(p:LocalDocumentPassage){
 const result:{quote:string;offset:number}[]=[];
 for(const line of p.quote.matchAll(/[^\r\n]+/gu)){
  // Keep the entire BOQ row and split prose at sentence starts. Keep decimal points and common abbreviations in the source line.
  const text=line[0];const parts=text.matchAll(/[^!?]+?(?:[.!?](?=\s+\p{Lu}|\s*$)|[!?]|$)/gu);
  for(const part of parts){const quote=part[0].trim();if(quote.length<10||quote.length>400)continue;result.push({quote,offset:p.offset+(line.index??0)+(part.index??0)+part[0].indexOf(quote)});}
 }
 return result;
}
function classifyEvidence(quote:string,role:ScopeRole,heading:boolean):{kind:ScopeAgentKind;industries:TenderIndustry[]}|null{
 const n=normalized(quote);
 const hasWork=work.test(n),hasDesign=designSupply.test(n)||designTitleOnly.test(n),hasRestriction=heading||context.test(n)||excluding.test(n)||/^(?:pytanie(?: nr)?\b|czy\b)/u.test(n)||/\?\s*$/u.test(quote),hasBoq=role==="boq"&&boqRow.test(n),hasScope=explicitScope.test(n);
 if(!hasWork&&!hasDesign&&!hasRestriction&&!hasBoq&&!hasScope&&!scopeTerms.test(n))return null;
 // Shared PFU classifier supplies the industry taxonomy; the multi-source agent separately checks source role and intent.
 const base=classifyScopeQuote(quote),industries=base?.industries??[];
 if(!hasWork&&!hasDesign&&!hasRestriction&&!hasBoq&&!hasScope&&!industries.length)return null;
 if(hasRestriction)return {kind:"restriction",industries};
 if(hasBoq&&!generic.test(n))return {kind:"boq",industries};
 const designWithExecution=designAndWorks.test(n)||actualExecution.test(n)&&/\b(?:obejmuje|przewiduje|nalezy wykonac)\b/u.test(n);
 if((designTitleOnly.test(n)&&!designWithExecution)||(hasDesign&&!actualExecution.test(n)&&!designWithExecution))return {kind:"design_or_supply",industries};
 if((hasWork||hasScope)&&!generic.test(n)&&role!=="contract"&&role!=="other"&&(!boilerplate.test(n)||actualExecution.test(n)&&scopeTerms.test(n)))return {kind:"works",industries};
 // A title that isn't recognized or a contract clause may contain relevant evidence, but is not a technical scope statement.
 if(!industries.length&&!hasWork&&!hasDesign)return null;
 return {kind:"mention",industries};
}
const order:ScopeAgentKind[]=["works","boq","restriction","design_or_supply","mention"];
function roundRobin(rows:ScopeAgentEvidence[]){
 const groups=new Map<string,ScopeAgentEvidence[]>();for(const e of rows){const a=groups.get(e.documentId)??[];a.push(e);groups.set(e.documentId,a);}
 const result:ScopeAgentEvidence[]=[];
 for(let i=0;;i++){let found=false;for(const a of groups.values()){if(a[i]){result.push(a[i]);found=true;}}if(!found)break;}
 return result;
}
export function recognizeTenderScope(documents:readonly FactDocument[],total:number|null):ScopeAgentResult{
 const selection=currentFactSeries(documents),latest=selection.latest.slice(0,FACT_DOCUMENT_SERIES_LIMIT);
 const docById=new Map(latest.map(d=>[d.id,d])),questionLines=new Map(latest.map(d=>[d.id,dateContextLines(typeof d.content_excerpt==="string"?d.content_excerpt.slice(0,CHAT_MAX_DOCUMENT_CHARS):"").filter(l=>!l.eligible)])),passages=collectLocalDocumentPassages(latest),rows:ScopeAgentEvidence[]=[],seen=new Set<string>();let scanned=0,scanLimited=false;
 outer:for(const p of passages.passages){const d=docById.get(p.documentId);if(!d||p.version!==d.version||p.title!==d.title||typeof d.content_excerpt!=="string")continue;
  const raw=d.content_excerpt,{role,roleBasis}=documentRole(d);
  for(const q of exactQuotes(p)){
   if(scanned>=SCOPE_AGENT_SCAN_LIMIT){scanLimited=true;break outer;}scanned++;
   if(raw.slice(q.offset,q.offset+q.quote.length)!==q.quote)continue;
   const request=(questionLines.get(d.id)??[]).some(l=>l.offset<=q.offset&&l.offset+l.quote.length>=q.offset+q.quote.length);
   const c=classifyEvidence(q.quote,role,request||contextHeading(raw,q.offset));if(!c)continue;
   const key=d.id+"\0"+normalized(q.quote);if(seen.has(key))continue;seen.add(key);
   rows.push({...c,id:d.id+":"+q.offset,documentId:d.id,title:d.title,version:d.version,role,roleBasis,sourceUrl:p.sourceUrl,page:p.pageLabel??null,offset:q.offset,quote:q.quote});
  }
 }
 const groups=new Map<TenderIndustry|"unknown",ScopeAgentEvidence[]>();
 for(const e of rows)for(const industry of e.industries.length?e.industries:["unknown" as const]){const a=groups.get(industry)??[];a.push(e);groups.set(industry,a);}
 const signals=[...groups].map(([industry,evidence])=>{
  const c=(k:ScopeAgentKind)=>evidence.filter(e=>e.kind===k).length,works=c("works"),boq=c("boq"),restriction=c("restriction");
  return {industry,label:industry==="unknown"?"Branża do ustalenia":INDUSTRY_CATALOG[industry],works,boq,design_or_supply:c("design_or_supply"),restriction,mention:c("mention"),workSeries:new Set(evidence.filter(e=>e.kind==="works"||e.kind==="boq").map(e=>normalized(e.title))).size,review:restriction>0&&(works>0||boq>0)};
 }).sort((a,b)=>(b.works+b.boq)-(a.works+a.boq)||a.label.localeCompare(b.label,"pl"));
 const ranked=order.map(k=>roundRobin(rows.filter(e=>e.kind===k))),quota=[24,14,12,6,4];
 const allocation=ranked.map((r,i)=>Math.min(r.length,quota[i]));
 let remaining=SCOPE_AGENT_LIMIT-allocation.reduce((a,b)=>a+b,0);
 for(let i=0;i<ranked.length&&remaining>0;i++){const extra=Math.min(remaining,ranked[i].length-allocation[i]);allocation[i]+=extra;remaining-=extra;}
 const evidence=ranked.flatMap((r,i)=>r.slice(0,allocation[i]));
 const reasons:string[]=[];
 if(total===null||total!==documents.length)reasons.push("Nie odczytano wszystkich wersji.");
 if(selection.ambiguous)reasons.push("Niejednoznaczne wersje serii: "+selection.ambiguous+".");
 if(selection.invalid)reasons.push("Rekordy bez poprawnej wersji lub identyfikatora: "+selection.invalid+".");
 if(selection.latest.length>latest.length||passages.coverage.documentLimitReached)reasons.push("Ograniczenie liczby serii.");
 const linkedIds=new Set(passages.passages.filter(p=>p.sourceUrl).map(p=>p.documentId));
 const missingLinks=latest.filter(d=>!linkedIds.has(d.id)).length;
 if(missingLinks)reasons.push("Serie bez potwierdzonego odsyłacza w odczytanym tekście: "+missingLinks+".");
 if(passages.coverage.duplicateRecords)reasons.push("Powtarzające się identyfikatory źródeł: "+passages.coverage.duplicateRecords+".");
 if(passages.coverage.readable<latest.length)reasons.push("Nie wszystkie aktualne serie mają tekst.");
 if(passages.coverage.truncated||passages.coverage.passageLimitReached||scanLimited)reasons.push("Ograniczony odczyt tekstu lub fragmentów.");
 if(passages.coverage.representedDocuments<passages.coverage.documentsWithPassages)reasons.push("Nie wszystkie serie mają reprezentowane fragmenty.");
 if(rows.length>evidence.length)reasons.push("Ograniczona lista cytatów: "+rows.length+" znalezionych.");
 const partial=reasons.length>0;
 return {method:"local_rules",status:partial?"partial":rows.length?"evidence":"none",evidence,signals,coverage:{versionsRead:documents.length,totalVersions:total,series:selection.series,currentSeries:latest.length,readable:passages.coverage.readable,represented:passages.coverage.representedDocuments,ambiguous:selection.ambiguous,invalid:selection.invalid,truncated:passages.coverage.truncated,scannedQuotes:scanned,found:rows.length,shown:evidence.length,omitted:rows.length-evidence.length,partial,reasons}};
}
