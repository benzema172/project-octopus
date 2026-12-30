import {currentFactSeries,FACT_DOCUMENT_SERIES_LIMIT,type FactDocument} from "./document-series";
import {amountContextLines} from "./amount-context";
import {scopeDocumentRole} from "./scope-agent";
import {collectLocalDocumentPassages,localDocumentPageAt} from "./local-document-semantic";
import {chatDocumentLink,CHAT_MAX_DOCUMENT_CHARS} from "./document-chat";
import type {FormalEvidence,FormalKind,TenderFormalAgentResult} from "./formal-agent-types";

const roleAllowed=new Set(["swz","notice","clarification","contract"]);
const sensitive=/(?:@|\b(?:PESEL|telefon|tel\.|e-mail|email|rachun(?:ek|ku|kiem) bankow|numer rachunku|nr rachunku|konto bankowe)\b|\b\d{2}(?:\s?\d{4}){6}\b|\b\d{3}[- ]\d{3}[- ]\d{3}\b)/iu;
const exclude=/[?]|\b(?:prosimy|wnosimy|przykład|przykładow|dotychczas|historyczn|poprzedni|nieaktualn|przed zmianą)\p{L}*\b/iu;
const explicit=/\b(?:wymaga(?:ne|ny|na)?|wymagane jest|obowiązkow\p{L}*|musi|muszą|należy|powinien|powinna|powinni|zobowiązan\p{L}*|warunek|wykaże|wykazać|dysponuje|dysponować|przedłoży|złoży|wnosi|wnieść|wniesie|co najmniej|minimum)\b/iu;
const negative=/\b(?:nie wymaga(?: się|ne|ny|na)?|nie jest wymagane|nie są wymagane|nie jest obowiązkow\p{L}*|nie ma obowiązku|nie przewiduje obowiązku|bez obowiązku|dobrowoln\p{L}*)\b/iu;
const rules:[FormalKind,RegExp][]=[
 ["references",/\b(?:referencj\p{L}*|doświadczeni\p{L}*|wykaz\p{L}* robót|(?:wykonał\p{L}*|wykonanie) (?:co najmniej|minimum|jedn\p{L}*|dwie|\d+)|w (?:okresie|ciągu) ostatnich \d+ lat)\b/iu],
 ["permissions",/\b(?:uprawnieni\p{L}* (?:budowlan\p{L}*|do kierowania|bez ograniczeń)|uprawnienia w specjalności)\b/iu],
 ["personnel",/\b(?:kierownik\p{L}* (?:budowy|robót)|personel\p{L}*|dysponowa\p{L}* osob\p{L}*|wykaz\p{L}* osób)\b/iu],
 ["insurance",/\b(?:ubezpieczeni\p{L}* (?:odpowiedzialności cywilnej|OC)|polisa OC|polisy OC)\b/iu],
 ["wadium",/\bwadium\b/iu],
 ["security",/\b(?:zabezpieczeni\p{L}* należytego wykonania (?:umowy|zamówienia)|zabezpieczeni\p{L}* wykonania umowy)\b/iu],
 ["proofs",/\b(?:JEDZ|wykaz\p{L}* (?:robót|osób)|oświadczeni\p{L}* (?:o spełnianiu|o braku podstaw|wykonawcy)|podmiotow\p{L}* środ\p{L}* dowodow\p{L}*)\b/iu],
 ["visit",/\b(?:wizj\p{L}* lokaln\p{L}*|oględzin\p{L}* miejsca)\b/iu],
];
const heading=/^(?:\d+(?:\.\d+)*[.)]?\s*)?(?:warunki udziału(?: w postępowaniu)?|zdolność techniczna lub zawodowa|wykaz podmiotowych środków dowodowych|wymagania dotyczące wadium|zabezpieczenie należytego wykonania umowy|wizja lokalna)\s*[:.]?$/iu;
const neutralHistory=/\b(?:zwrot\p{L}* wadium|zatrzyman\p{L}* wadium|przepad\p{L}* wadium|zwrot\p{L}* zabezpieczenia|termin zwolnienia zabezpieczenia|wniesione wadium)\b/iu;
const headingsOther=/^(?:\d+(?:\.\d+)*[.)]?\s*)?(?:opis przedmiotu|kryteria oceny|termin składania|warunki umowy|sposób obliczenia ceny|informacje ogólne)\b/iu;
const amendment=/^(?:\d+[.)]\s*)?(?:odpowiedź(?:\s+(?:nr\.?\s*)?\d+)?|wyjaśnienie zamawiającego|stanowisko zamawiającego)\s*[:–-]/iu;
const amount=/\b\d[\d\s.,]*\s*(?:zł|PLN|%)(?!\p{L})/iu;
// A structured SWZ row can split a role, its required count and its
// qualification across three adjacent lines. Keep them as one exact citation;
// never infer a total from separate roles (one person may combine functions).
const staffRole=/^(?:[A-Z]\.\d{1,2}\.\s+)?Osoba do kierowania (?:budową|robotami(?: [\p{L}-]+){0,4})(?:,\s*dla Zadania Nr \d{1,2})?\s*\(kierownik (?:budowy|robót)\)$/iu;
const staffCombination=/^Zamawiający dopuszcza łączenie funkcji(?:\s*\([^()]{1,100}\))? przez osoby posiadające uprawnienia różnych specjalności\.?$/iu;
const staffCount=/^wymagana liczba osób\s*:\s*[1-9]\d?\s+(?:osoba|osoby|osób)\.?$/iu;
const staffQualification=/^wymagane uprawnienia\s*:\s*posiada uprawnienia do kierowania robotami budowlanymi(?: w zakresie:[^\r\n]+)?\.?$/iu;
function staffBlock(raw:string,lines:ReturnType<typeof amountContextLines>,index:number){
 const a=lines[index],b=lines[index+1],c=lines[index+2];
 if(!a||!b||!c||![a,b,c].every(x=>x.amountEligible)||!staffRole.test(a.text)||!staffCount.test(b.text)||!staffQualification.test(c.text))return null;
 const adjacent=(left:typeof a,right:typeof a)=>/^[ \t]*\r?\n[ \t]*$/u.test(raw.slice(left.offset+left.quote.length,right.offset));
 if(!adjacent(a,b)||!adjacent(b,c))return null;
 const quote=raw.slice(a.offset,c.offset+c.quote.length);
 return quote.length<=500&&!sensitive.test(quote)&&!exclude.test(quote)&&!negative.test(quote)?{offset:a.offset,quote}:null;
}
function formRole(d:FactDocument){const r=scopeDocumentRole(d.title);if(r!=="other")return r;const h=d.content_excerpt?.slice(0,600).split(/\r?\n/u).map(s=>s.trim()).find(s=>s&&!s.startsWith("["))??"";return /^(?:swz\b|specyfikacja warunków zamówienia|ogłoszenie o zamówieniu|odpowiedzi na pytania|wyjaśnienia)/iu.test(h)?scopeDocumentRole(h):"other";}
export function recognizeTenderFormal(documents:readonly FactDocument[],total:number|null):TenderFormalAgentResult{
 const selection=currentFactSeries(documents),latest=selection.latest.slice(0,FACT_DOCUMENT_SERIES_LIMIT),passages=collectLocalDocumentPassages(latest),rows:FormalEvidence[]=[];
 const pageMap=new Map<string,typeof passages.passages>();for(const p of passages.passages){const a=pageMap.get(p.documentId)??[];a.push(p);pageMap.set(p.documentId,a);}
 let clipped=false;const seen=new Set<string>(),batches:FormalEvidence[][]=[];
 for(const d of latest){const raw=d.content_excerpt;if(typeof raw!=="string"||!raw.trim())continue;const role=formRole(d);if(!roleAllowed.has(role))continue;
  const lines=amountContextLines(raw.slice(0,CHAT_MAX_DOCUMENT_CHARS));let context=0,answer=false;const entries:FormalEvidence[]=[];
  for(let i=0;i<lines.length;i++){const l=lines[i];if(amendment.test(l.quote))answer=true;if(!l.amountEligible){context=0;answer=false;continue;}
   if(heading.test(l.text)){context=8;continue;}if(headingsOther.test(l.text))context=0;
   const inContext=context>0;if(context>0)context--;
   if(l.quote.length<8||l.quote.length>500){if(l.quote.length>500)clipped=true;continue;}
   if(exclude.test(l.text)||sensitive.test(l.quote)||neutralHistory.test(l.text)||role==="clarification"&&!answer&&!explicit.test(l.text)&&!negative.test(l.text))continue;
   const staff=(role==="swz"||role==="notice")?staffBlock(raw,lines,i):null;
   if(staff){
    const key=d.id+"\0personnel\0"+staff.quote;if(seen.has(key))continue;seen.add(key);
    if(entries.length>=40){clipped=true;continue;}
    entries.push({id:d.id+":"+staff.offset+":personnel",documentId:d.id,title:d.title,version:d.version,page:localDocumentPageAt(d,staff.offset,staff.quote),offset:staff.offset,quote:staff.quote,sourceUrl:chatDocumentLink(d.source_url),kind:"personnel",requirement:"required"});
    continue;
   }
   if((role==="swz"||role==="notice")&&staffCombination.test(l.text)){
    const key=d.id+"\0personnel\0"+l.quote;if(seen.has(key))continue;seen.add(key);
    if(entries.length>=40){clipped=true;continue;}
    entries.push({id:d.id+":"+l.offset+":personnel",documentId:d.id,title:d.title,version:d.version,page:localDocumentPageAt(d,l.offset,l.quote),offset:l.offset,quote:l.quote,sourceUrl:chatDocumentLink(d.source_url),kind:"personnel",requirement:"review"});
    continue;
   }
   const matches=rules.filter(([,p])=>p.test(l.text));if(!matches.length)continue;
   const isNegative=negative.test(l.text)||/\bwymaga(?:ne|ny|na)?(?:\s+[^:]{1,80})?\s*:\s*nie\s*\.?$/iu.test(l.text),isExplicit=explicit.test(l.text);
   for(const [kind] of matches){if(role==="contract"&&!["security","insurance","personnel","permissions"].includes(kind))continue;
    const labelMoney=(kind==="wadium"||kind==="security")&&amount.test(l.text)&&!/:\s*0(?:[,.]0+)?\s*(?:zł|PLN|%)/iu.test(l.text)&&/^(?:\d+(?:\.\d+)*[.)]?\s*)?(?:(?:kwota|wysokość)\s+)?(?:wadium|zabezpieczenie należytego wykonania umowy)\s*[:–-]/iu.test(l.text);
    if(!inContext&&!isNegative&&!isExplicit&&!labelMoney)continue;
    const clauseNegative=isNegative&&matches.length===1&&!amount.test(l.text);
    // A mixed clause is review-only; do not attach a negation to a different requirement.
    const requirement:FormalEvidence["requirement"]=clauseNegative?"not_required":isNegative||role==="contract"||!isExplicit&&!labelMoney?"review":"required";
    const key=d.id+"\0"+kind+"\0"+l.quote;if(seen.has(key))continue;seen.add(key);
    if(entries.length>=40){clipped=true;continue;}
    const p=pageMap.get(d.id)?.find(p=>p.offset<=l.offset&&p.offset+p.quote.length>=l.offset+l.quote.length);
    entries.push({id:d.id+":"+l.offset+":"+kind,documentId:d.id,title:d.title,version:d.version,page:p?.pageLabel??localDocumentPageAt(d,l.offset,l.quote),offset:l.offset,quote:l.quote,sourceUrl:p?.sourceUrl??chatDocumentLink(d.source_url),kind,requirement});
   }
  }batches.push(entries);
 }
 outer:for(let i=0;i<40;i++)for(const b of batches){if(!b[i])continue;if(rows.length>=160){clipped=true;break outer;}rows.push(b[i]);}
 const opposed=rules.map(([k])=>k).filter(k=>rows.some(r=>r.kind===k&&r.requirement==="required")&&rows.some(r=>r.kind===k&&r.requirement==="not_required"));
 const evidence=rows.slice(0,32),reasons:string[]=[];
 if(total===null||total!==documents.length)reasons.push("Nie odczytano wszystkich wersji.");
 if(selection.invalid||selection.ambiguous)reasons.push("Nieprawidłowe lub równorzędne wersje serii.");
 if(selection.latest.length>latest.length||passages.coverage.documentLimitReached)reasons.push("Limit aktualnych serii.");
 if(passages.coverage.readable<latest.length)reasons.push("Nie wszystkie aktualne serie mają tekst.");
 if(passages.coverage.truncated||passages.coverage.passageLimitReached||clipped||rows.length>evidence.length)reasons.push("Ograniczony odczyt cytatów.");
 if(!latest.some(d=>roleAllowed.has(formRole(d))&&d.content_excerpt?.trim()))reasons.push("Brak rozpoznanych wyciągów formalnych.");
 if(rows.some(r=>!r.sourceUrl))reasons.push("Niektóre dowody nie mają odsyłacza do źródła.");
 return {method:"local_formal",evidence,opposed,coverage:{series:selection.series,readable:passages.coverage.readable,versionsRead:documents.length,totalVersions:total,found:rows.length,shown:evidence.length,partial:reasons.length>0,reasons}};
}
