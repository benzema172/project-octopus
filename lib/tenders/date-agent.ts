import {dateContextLines} from "./date-context";
import {currentFactSeries,FACT_DOCUMENT_SERIES_LIMIT,type FactDocument} from "./document-series";
import {collectLocalDocumentPassages} from "./local-document-semantic";
import {chatDocumentLink} from "./document-chat";
import {warsawTime} from "./scanner";
import {deadlineTimestamp} from "./offer-review";
import type {TenderDateAgentResult,TenderDateEvidence,TenderDateKind,TenderDateValue} from "./date-agent-types";
type StoredDates={offer_deadline?:string|null;questions_deadline?:string|null;site_visit_at?:string|null};
type Statement={kind:TenderDateKind;value:TenderDateValue;before:TenderDateValue|null;quote:string;offset:number};
const months=["stycznia","lutego","marca","kwietnia","maja","czerwca","lipca","sierpnia","września","października","listopada","grudnia"];
const labels=[
 ["offer","(?:termin(?:u)? składania ofert|termin(?:u)? złożenia ofert|oferty należy złożyć)"],
 ["opening","(?:termin(?:u)? otwarcia ofert|otwarcie ofert)"],
 ["questions","(?:termin(?:u)? zadawania pytań|termin(?:u)? składania pytań|termin(?:u)? składania wniosków o wyjaśnienie treści SWZ)"],
 ["visit","(?:termin(?:u)? wizji lokalnej|wizja lokalna)"],
 ["binding","(?:termin(?:u)? związania ofertą|ofertą wykonawca jest związany do)"],
] as const;
const fieldPrefix="(?:\\d+(?:\\.\\d+){0,4}(?:\\.\\)?|\\))?\\s*)?";
const introduction="(?:\\s+(?:upływa|odbędzie się|nastąpi|przypada|jest wyznaczony))?\\s*[:–-]?\\s*(?:(?:do|w dniu|na dzień|dnia|w terminie)\\s+)?";
const valuePattern=/^(?:(20\d{2})[-./](\d{1,2})[-./](\d{1,2})|(\d{1,2})[./-](\d{1,2})[./-](20\d{2})|(\d{1,2})\s+([\p{L}]+)\s+(20\d{2}))(?:\s*r\.?)?(?:\s*,?\s*(?:(?:o\s+)?godz\.?\s*|o\s+)?(\d{1,2}:\d{2}(?::\d{2})?))?\s*\.?$/iu;
const pad=(s:string)=>s.padStart(2,"0");
const localDayFormat=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"});
function dateValue(text:string):TenderDateValue|null{
 const m=valuePattern.exec(text.trim());if(!m)return null;
 const year=m[1]??m[6]??m[9],month=m[2]??m[5]??String(months.indexOf((m[8]??"").toLocaleLowerCase("pl-PL"))+1),day=m[3]??m[4]??m[7];
 if(Number(month)<1||Number(month)>12||Number(day)<1||Number(day)>new Date(Date.UTC(Number(year),Number(month),0)).getUTCDate())return null;
 const civil=year+"-"+pad(month)+"-"+pad(day);if(!m[10])return {day:civil,instant:null,precision:"day"};
 const t=m[10].split(":");const time=[pad(t[0]),t[1],...(t.length>2?[t[2]]:[])].join(":");const instant=warsawTime(civil,time);
 return instant?{day:civil,instant,precision:"instant"}:null;
}
const isRequest=/[?]|\b(?:prosimy|wnosimy|wniosek o przesunięcie|przykład|przykładowy|projekt zmiany|nie dotyczy|nie obowiązuje|dotychczas|historyczny|poprzedni)\b/iu;
const same=(a:TenderDateValue,b:TenderDateValue)=>a.day===b.day&&a.instant===b.instant;
const labelPatterns=labels.map(([kind,pattern])=>({kind,heading:new RegExp("^"+fieldPrefix+pattern+"\\s*:?$","iu"),direct:new RegExp("^"+fieldPrefix+pattern+introduction+"(.+)$","iu"),flattened:new RegExp("^"+fieldPrefix+pattern+"\\s*:?\\s+Przed zmianą\\s*:\\s*(.+?)\\s+Po zmianie\\s*:\\s*(.+)$","iu"),change:new RegExp("^"+fieldPrefix+"(?:Zmiana\\s+)?"+pattern+"\\s*(?:[:–-]\\s*)?(?:z\\s+)(.+?)\\s+na\\s+(.+)$","iu")}));
function kindForLabel(label:string){return labelPatterns.find(p=>p.heading.test(label))?.kind??null;}
function parseDirect(line:string){for(const {kind,direct} of labelPatterns){const m=direct.exec(line);if(!m)continue;const value=dateValue(m[1]);if(value)return {kind,value};}return null;}
function parseStatements(rawText:string,limit=20){
 const raw=rawText.slice(0,24000),lines=dateContextLines(raw);let limited=raw.length<rawText.length;const rows:Statement[]=[];
 for(let i=0;i<lines.length;i++){
  const l=lines[i];if(!l.eligible||l.text.length<5||l.quote.length>500||isRequest.test(l.text))continue;
  let found:Statement|null=null;
  // Three adjoining labelled lines from the same document. Never pair a
  // historical date in one source with a date in another.
  const heading=kindForLabel(l.text),old=lines[i+1],next=lines[i+2];
  if(heading&&old?.eligible&&next?.eligible&&/^\s*$/.test(raw.slice(l.offset+l.quote.length,old.offset))&&/^\s*$/.test(raw.slice(old.offset+old.quote.length,next.offset))){
   const a=/^Przed zmianą\s*:\s*(.+)$/iu.exec(old.quote),b=/^Po zmianie\s*:\s*(.+)$/iu.exec(next.quote);
   const before=a&&dateValue(a[1]),value=b&&dateValue(b[1]);if(before&&value){found={kind:heading,before,value,offset:l.offset,quote:raw.slice(l.offset,next.offset+next.quote.length)};i+=2;}
  }
  if(!found&&heading&&old?.eligible&&/^\s*$/.test(raw.slice(l.offset+l.quote.length,old.offset))){const value=dateValue(old.quote);if(value){found={kind:heading,before:null,value,offset:l.offset,quote:raw.slice(l.offset,old.offset+old.quote.length)};i++;}}
  if(!found){for(const {kind,flattened,change} of labelPatterns){const m=flattened.exec(l.text)??change.exec(l.text);if(!m)continue;const before=dateValue(m[1]),value=dateValue(m[2]);if(before&&value){found={kind,before,value,quote:l.quote,offset:l.offset};break;}}}
  if(!found){const direct=parseDirect(l.text);if(direct)found={...direct,before:null,quote:l.quote,offset:l.offset};}
  // A PDF/OCR line break can split an explicit local hour from its date.
  // Bind only the next physical line labelled as an hour, never a blank-gap,
  // unlabelled number or a different question/answer section.
  if(found&&!found.before&&found.value.precision==="day"){
   const hour=lines[i+1],end=found.offset+found.quote.length;
   if(hour?.eligible&&hour.answerBlock===lines[i].answerBlock&&/^\r?\n[ \t]*$/u.test(raw.slice(end,hour.offset))){
    const m=/^(?:o\s+)?(?:godz\.?|godzina)\s*:?\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*\.?$/iu.exec(hour.quote);
    if(m){
     const time=m[1].split(":");time[0]=pad(time[0]);
     const instant=warsawTime(found.value.day,time.join(":"));
     i++;
     if(instant)found={...found,value:{day:found.value.day,instant,precision:"instant"},quote:raw.slice(found.offset,hour.offset+hour.quote.length)};
     else {found=null;limited=true;}
    }
   }
  }
  if(found){if(rows.length>=limit){limited=true;break;}rows.push(found);}
 }
 return {rows,limited};
}
function storedValue(kind:TenderDateKind,stored:StoredDates):TenderDateValue|null|undefined{
 const raw=kind==="offer"?stored.offer_deadline:kind==="questions"?stored.questions_deadline:kind==="visit"?stored.site_visit_at:undefined;
 if(kind==="opening"||kind==="binding")return undefined;
 const time=deadlineTimestamp(raw);if(time!==null)return {day:localDayFormat.format(new Date(time)),instant:new Date(time).toISOString(),precision:"instant"};
 if(typeof raw==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(raw))return dateValue(raw);
 return null;
}
function comparison(kind:TenderDateKind,v:TenderDateValue,stored:StoredDates):TenderDateEvidence["comparison"]{
 const prior=storedValue(kind,stored);if(prior===undefined)return "not_comparable";if(!prior)return "unrecorded";
 if(same(prior,v))return "matches";
 return prior.day!==v.day||prior.instant&&v.instant&&prior.instant!==v.instant?"differs":"same_day";
}
export function recognizeTenderDates(documents:readonly FactDocument[],total:number|null,stored:StoredDates):TenderDateAgentResult{
 const selection=currentFactSeries(documents),latest=selection.latest.slice(0,FACT_DOCUMENT_SERIES_LIMIT),passages=collectLocalDocumentPassages(latest),rows:TenderDateEvidence[]=[];
 const pageMap=new Map<string,typeof passages.passages>();for(const p of passages.passages){const a=pageMap.get(p.documentId)??[];a.push(p);pageMap.set(p.documentId,a);}
 const batches=latest.flatMap(d=>{const raw=d.content_excerpt;if(typeof raw!=="string"||!raw.trim())return [];return [{d,raw,...parseStatements(raw)}];});
 let limited=batches.some(b=>b.limited);const seen=new Set<string>();
 outer:for(let i=0;i<20;i++)for(const b of batches){const r=b.rows[i];if(!r)continue;if(rows.length>=120){limited=true;break outer;}if(b.raw.slice(r.offset,r.offset+r.quote.length)!==r.quote)continue;
 const key=b.d.id+"\0"+r.kind+"\0"+r.quote;if(seen.has(key))continue;seen.add(key);
 const p=pageMap.get(b.d.id)?.find(p=>p.offset<=r.offset&&p.offset+p.quote.length>=r.offset+r.quote.length);
 rows.push({id:b.d.id+":"+r.offset,documentId:b.d.id,title:b.d.title,version:b.d.version,page:p?.pageLabel??null,offset:r.offset,quote:r.quote,sourceUrl:p?.sourceUrl??chatDocumentLink(b.d.source_url),kind:r.kind,value:r.value,before:r.before,superseded:false,comparison:comparison(r.kind,r.value,stored)});
 }
 // Explicit, source-linked change chains can distinguish an old date from
 // conflicting current dates. Exact precision is necessary and ambiguous
 // branching or cyclic chains are never silently resolved.
 const keyOf=(v:TenderDateValue)=>v.day+":"+String(v.instant);
 for(const [kind] of labels){const relevant=rows.filter(r=>r.kind===kind),edges=new Map<string,Set<string>>();
  for(const r of relevant){if(!r.before||!r.sourceUrl||same(r.before,r.value))continue;const a=keyOf(r.before),b=keyOf(r.value),next=edges.get(a)??new Set<string>();next.add(b);edges.set(a,next);}
  const valid=[...edges.values()].every(s=>s.size===1)&&[...edges.keys()].every(start=>{const visited=new Set<string>();let node=start;while(edges.has(node)){if(visited.has(node))return false;visited.add(node);node=[...edges.get(node)!][0];}return true;});
  if(valid)for(const r of relevant)r.superseded=edges.has(keyOf(r.value));
 }
 const conflicts=labels.map(([k])=>k).filter(k=>{const values=rows.filter(r=>r.kind===k&&!r.superseded).map(r=>r.value);return values.some(a=>values.some(b=>a.day!==b.day||a.instant&&b.instant&&a.instant!==b.instant));});
 rows.sort((a,b)=>Number(a.superseded)-Number(b.superseded)||Number(b.comparison==="differs")-Number(a.comparison==="differs")||Number(!!b.before)-Number(!!a.before)||labels.findIndex(([k])=>k===a.kind)-labels.findIndex(([k])=>k===b.kind));
 const evidence=rows.slice(0,24),reasons:string[]=[];
 if(total===null||total!==documents.length)reasons.push("Nie odczytano wszystkich wersji.");
 if(selection.invalid||selection.ambiguous)reasons.push("Nieprawidłowe lub równorzędne wersje serii.");
 if(selection.latest.length>latest.length||passages.coverage.documentLimitReached)reasons.push("Limit aktualnych serii.");
 if(passages.coverage.readable<latest.length)reasons.push("Nie wszystkie aktualne serie mają tekst.");
 if(passages.coverage.truncated||passages.coverage.passageLimitReached||limited||rows.length>evidence.length)reasons.push("Ograniczony odczyt fragmentów lub kandydatur.");
 if(rows.some(r=>!r.sourceUrl))reasons.push("Niektóre dowody nie mają odsyłacza do źródła.");
 return {method:"local_dates",evidence,conflicts,coverage:{series:selection.series,readable:passages.coverage.readable,versionsRead:documents.length,totalVersions:total,found:rows.length,shown:evidence.length,partial:reasons.length>0,reasons},
 review:{matches:rows.filter(r=>!r.superseded&&r.comparison==="matches").length,different:rows.filter(r=>!r.superseded&&r.comparison==="differs").length,dayOnly:rows.filter(r=>!r.superseded&&r.value.precision==="day").length,unrecorded:rows.filter(r=>!r.superseded&&r.comparison==="unrecorded").length,changes:rows.filter(r=>r.before&&!same(r.before,r.value)).length}};
}
