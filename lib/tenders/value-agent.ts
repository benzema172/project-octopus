import {currentFactSeries,FACT_DOCUMENT_SERIES_LIMIT,type FactDocument} from "./document-series";
import {collectLocalDocumentPassages} from "./local-document-semantic";
import {chatDocumentLink} from "./document-chat";
import {amountContextLines} from "./amount-context";
import {positivePln,type TenderValue,type ValueBasis} from "./value";
import {officialPlanUrl,type PlannedTenderValue} from "./planned-value";
import type {AmountEvidence,AmountKind,AmountScope,TenderAmountAgentResult} from "./value-agent-types";
type StoredAmounts=TenderValue&PlannedTenderValue;
const labels=[
 ["estimate","(?:szacunkowa wartość (?:całego )?zamówienia|wartość szacunkowa zamówienia)"],
 ["order_value","(?:całkowita wartość zamówienia|wartość całkowita zamówienia|wartość zamówienia|wartość części(?:\\s+(?:nr\\.?\\s*)?\\d{1,4})?)"],
 ["buyer_budget","(?:kwota,? jaką zamawiający zamierza przeznaczyć na sfinansowanie zamówienia|kwota przeznaczona na sfinansowanie zamówienia|kwota przeznaczona na realizację zamówienia|budżet zamawiającego)"],
 ["plan","(?:(?:orientacyjna|planowana|przewidywana) wartość zamówienia|wartość zamówienia w planie postępowań)"],
 ["offer","(?:cena oferty|wartość oferty|najniższa cena oferty)"],
 ["award","(?:wartość udzielonego zamówienia|cena wybranej oferty|wartość wybranej oferty)"],
 ["wadium","(?:wadium|kwota wadium|wysokość wadium)"],
 ["contract","(?:wartość umowy|wynagrodzenie umowne|cena umowy)"],
 ["threshold","(?:próg (?:unijny|stosowania ustawy)|minimalna wartość referencji|wartość wymaganych referencji)"],
] as const;
const prefix="(?:\\d+(?:\\.\\d+){0,4}(?:\\.\\)?|\\))?\\s*)?",part="(?:\\s+(?:dla\\s+)?części\\s*(?:nr\\.?\\s*)?([0-9]{1,4}))?",total="(\\s+(?:łącznie|ogółem|dla całości))?";
const patterns=labels.map(([kind,pattern])=>({kind,pattern:new RegExp("^"+prefix+"("+pattern+")"+part+total+"\\s*(?:\\(?\\s*(netto|brutto)\\s*\\)?)?\\s*[:–-]\\s*(.*?)$","iu")}));
const amountPattern=/^(\d{1,12}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,3}|\d{1,3}(?:\.\d{3}){1,3})(?:([,.])(\d{1,2}))?\s*(?:PLN|zł)\s*(?:\(?\s*(netto|brutto)\s*\)?)?\s*\.?$/iu;
const disallowed=/[?]|\b(?:prosimy|wnosimy|przykład|przykładow|nie dotyczy|przed zmianą|dotychczas|historyczn|poprzedni|nieaktualn)\p{L}*\b/iu;
const lotTitle=/\b(?:część|części|pakiet|zadanie)\s*(?:nr\.?\s*)?\d{1,4}\b/iu;
const lotHeading=/^(?:\d+[.)]\s*)?(?:część|pakiet|zadanie)\s*(?:nr\.?\s*)?\d{1,4}\b\s*[:–-]?/iu;
const wholeLabel=/\b(?:całkowita|całego|całości|łącznie|ogółem)\b/iu;
const qualifier=(v:string|undefined):ValueBasis|null=>v?.toLowerCase()==="netto"?"net":v?.toLowerCase()==="brutto"?"gross":null;
function parseAmount(text:string,earlier?:string){
 const a=amountPattern.exec(text.trim());if(!a)return null;
 // Dotted thousands without an explicit comma are ambiguous with fractional
 // currency unless at least two groups make the convention unambiguous.
 if(a[1].includes(".")&&(a[2]==="."||!a[2]&&a[1].split(".").length===2))return null;
 const n=positivePln(a[1].replace(/[. \u00a0\u202f]/g,"")+(a[3]?"."+a[3]:""));
 const first=qualifier(earlier),last=qualifier(a[4]);if(n===null||first&&last&&first!==last)return null;
 return {amount:n,basis:first??last};
}
type Statement={kind:AmountKind;basis:ValueBasis|null;amount:number;scope:AmountScope;position:string|null;quote:string;offset:number};
function parseStatements(rawText:string,title:string){
 const raw=rawText.slice(0,24000),rows:Statement[]=[];let limited=raw.length<rawText.length,lot=lotTitle.test(title),position:string|null=null;
 const lines=amountContextLines(raw);
 for(let i=0;i<lines.length;i++){const l=lines[i];
  if(!l.amountEligible||l.text.length<5||l.quote.length>500||disallowed.test(l.text))continue;
  if(lotHeading.test(l.text))lot=true;
  const pos=/^(?:pozycja (?:w )?plan(?:u|ie)|numer pozycji(?: w planie)?)\s*:\s*([12]\.[123]\.[1-9]\d{0,3})\s*$/iu.exec(l.text);
  if(pos){position=pos[1];continue;}
  for(const p of patterns){const m=p.pattern.exec(l.text);if(!m)continue;
   let quote=l.quote,amountText=m[5],takeNext=false;
   const next=lines[i+1];if(!amountText.trim()&&next?.amountEligible&&/^\s*$/.test(raw.slice(l.offset+l.quote.length,next.offset))){amountText=next.text;takeNext=true;quote=raw.slice(l.offset,next.offset+next.quote.length);}
   const val=parseAmount(amountText,m[4]);if(!val)continue;
   const scope:AmountScope=m[2]||/wartość części/iu.test(m[1])?"lot":m[3]||wholeLabel.test(m[1])?"whole_explicit":lot?"lot":"unqualified";
   // Explicit whole wording doesn't make a bidder offer, award or deposit an
   // order estimate. The classification is independent of scope.
   if(rows.length>=20){limited=true;return {rows,limited,hasLotContext:lot};}
   rows.push({kind:p.kind,...val,scope,position:p.kind==="plan"?position:null,quote,offset:l.offset});if(takeNext)i++;break;
  }
 }
 return {rows,limited,hasLotContext:lot};
}
function officialEstimateField(quote:string,source:string|null){
 if(!source||!/^4\.1\.5\.\)?\s*Wartość zamówienia(?:\s*\(?\s*(?:netto|brutto)\s*\)?)?\s*[:–-]/iu.test(quote))return false;
 try{const u=new URL(source);return u.hostname==="ezamowienia.gov.pl"&&/^\/mo-client-board\/bzp\/notice-details\/20\d{2}\/BZP \d{8}\/01$/u.test(decodeURIComponent(u.pathname));}catch{return false;}
}
const other=(k:AmountKind)=>["offer","award","wadium","contract","threshold"].includes(k);
const cents=(n:number)=>Math.round(n*100);
const planPositions=(s:StoredAmounts)=>Array.isArray(s.planned_value_items)&&s.planned_value_items.length?s.planned_value_items.map(p=>p.position):typeof s.planned_value_position==="string"?[s.planned_value_position]:[];
function compare(r:Statement,stored:StoredAmounts,source:string|null,hasLots:boolean):AmountEvidence["comparison"]{
 if(!source||other(r.kind)||!r.basis||r.scope==="lot"||hasLots&&r.scope!=="whole_explicit")return "not_comparable";
 if(r.kind==="plan"){
   const amount=positivePln(stored.planned_value_pln),positions=planPositions(stored);
   if(amount===null)return "unrecorded";
   if(r.basis!=="net"||positions.length!==1||r.position!==positions[0]||!source||!officialPlanUrl(source,stored.planned_value_plan_ref)||!officialPlanUrl(stored.planned_value_source_url,stored.planned_value_plan_ref))return "not_comparable";
   return cents(amount)===cents(r.amount)?"matches":"differs";
 }
 const amount=positivePln(stored.value_pln);if(amount===null)return "unrecorded";
 const matchingKind=r.kind==="estimate"&&stored.value_kind==="official_estimate"||r.kind==="buyer_budget"&&stored.value_kind==="buyer_budget"||r.kind==="order_value"&&stored.value_kind==="manual_verified";
 if(!matchingKind||r.basis!==stored.value_basis)return "not_comparable";
 return cents(amount)===cents(r.amount)?"matches":"differs";
}
export function recognizeTenderAmounts(documents:readonly FactDocument[],total:number|null,stored:StoredAmounts):TenderAmountAgentResult{
 const selection=currentFactSeries(documents),latest=selection.latest.slice(0,FACT_DOCUMENT_SERIES_LIMIT),passages=collectLocalDocumentPassages(latest),rows:AmountEvidence[]=[];
 const pageMap=new Map<string,typeof passages.passages>();for(const p of passages.passages){const a=pageMap.get(p.documentId)??[];a.push(p);pageMap.set(p.documentId,a);}
 const batches=latest.flatMap(d=>{const raw=d.content_excerpt;if(typeof raw!=="string"||!raw.trim())return [];return [{d,raw,...parseStatements(raw,d.title)}];});
 const hasLots=batches.some(b=>b.hasLotContext||b.rows.some(r=>r.scope==="lot"));let limited=batches.some(b=>b.limited);const seen=new Set<string>();
 outer:for(let i=0;i<20;i++)for(const b of batches){const r=b.rows[i];if(!r)continue;if(rows.length>=120){limited=true;break outer;}if(b.raw.slice(r.offset,r.offset+r.quote.length)!==r.quote)continue;
 const key=b.d.id+"\0"+r.kind+"\0"+r.quote;if(seen.has(key))continue;seen.add(key);
 const p=pageMap.get(b.d.id)?.find(p=>p.offset<=r.offset&&p.offset+p.quote.length>=r.offset+r.quote.length),sourceUrl=p?.sourceUrl??chatDocumentLink(b.d.source_url);
 const classified={...r,kind:r.kind==="order_value"&&officialEstimateField(r.quote,sourceUrl)?"estimate" as const:r.kind};
 rows.push({id:b.d.id+":"+r.offset,documentId:b.d.id,title:b.d.title,version:b.d.version,page:p?.pageLabel??null,offset:r.offset,quote:r.quote,sourceUrl,kind:classified.kind,amount:r.amount,basis:r.basis,scope:r.scope,position:r.position,comparison:compare(classified,stored,sourceUrl,hasLots)});
 }
 const conflicts:Array<{kind:AmountKind;basis:ValueBasis}>=[];
 for(const [kind] of labels){if(other(kind)||kind==="plan")continue;for(const basis of ["net","gross"] as const){const comparable=rows.filter(r=>r.kind===kind&&r.basis===basis&&r.scope!=="lot"&&(!hasLots||r.scope==="whole_explicit"));if(new Set(comparable.map(r=>cents(r.amount))).size>1)conflicts.push({kind,basis});}}
 rows.sort((a,b)=>Number(other(a.kind))-Number(other(b.kind))||Number(b.comparison==="differs")-Number(a.comparison==="differs")||Number(a.scope==="lot")-Number(b.scope==="lot")||Number(!a.basis)-Number(!b.basis));
 const evidence=rows.slice(0,24),reasons:string[]=[];
 if(total===null||total!==documents.length)reasons.push("Nie odczytano wszystkich wersji.");
 if(selection.invalid||selection.ambiguous)reasons.push("Nieprawidłowe lub równorzędne wersje serii.");
 if(selection.latest.length>latest.length||passages.coverage.documentLimitReached)reasons.push("Limit aktualnych serii.");
 if(passages.coverage.readable<latest.length)reasons.push("Nie wszystkie aktualne serie mają tekst.");
 if(passages.coverage.truncated||passages.coverage.passageLimitReached||limited||rows.length>evidence.length)reasons.push("Ograniczony odczyt fragmentów lub kandydatur.");
 if(rows.some(r=>!r.sourceUrl))reasons.push("Niektóre dowody nie mają odsyłacza do źródła.");
 const actual=positivePln(stored.value_pln),plan=positivePln(stored.planned_value_pln);
 return {method:"local_amounts",evidence,conflicts,stored:{actual:actual!==null&&(stored.value_basis==="net"||stored.value_basis==="gross")&&typeof stored.value_kind==="string"?{amount:actual,basis:stored.value_basis,kind:stored.value_kind,source:chatDocumentLink(stored.value_source_url)}:null,plan:plan!==null?{amount:plan,positions:planPositions(stored),source:officialPlanUrl(stored.planned_value_source_url,stored.planned_value_plan_ref)}:null},coverage:{series:selection.series,readable:passages.coverage.readable,versionsRead:documents.length,totalVersions:total,found:rows.length,shown:evidence.length,partial:reasons.length>0,reasons},
 review:{matches:rows.filter(r=>r.comparison==="matches").length,different:rows.filter(r=>r.comparison==="differs").length,unrecorded:rows.filter(r=>r.comparison==="unrecorded").length,basisUnknown:rows.filter(r=>!r.basis).length,lots:rows.filter(r=>r.scope==="lot").length,other:rows.filter(r=>other(r.kind)).length}};
}
