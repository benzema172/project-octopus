import {currentFactSeries,FACT_DOCUMENT_SERIES_LIMIT,type FactDocument} from "./document-series";
import {chatDocumentLink} from "./document-chat";
import {collectLocalDocumentPassages} from "./local-document-semantic";
import {scopeDocumentRole} from "./scope-agent";
import {parseWorksiteStatements} from "./worksite-statements";
import {extractWorksite,type WorksiteEvidence} from "./worksite";
import {parseWorksiteSet} from "./worksite-set";
import type {WorksiteAgentEvidence,WorksiteAgentResult} from "./worksite-agent-types";
export const WORKSITE_AGENT_LIMIT=24;
export const WORKSITE_AGENT_SCAN_LIMIT=120;
export type StoredWorksite={work_location?:string|null;location_review_status?:string|null;latitude?:number|null;longitude?:number|null;location_accuracy_km?:number|null;location_review_source?:string|null;worksite_set?:unknown};
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);
const simc=(s:string|null|undefined)=>/\bSIMC (\d{7})\b/u.exec(s??"")?.[1]??null;
const fold=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l").replace(/\s+/gu," ").trim();
const storedPointIds=(s:StoredWorksite)=>new Set([simc(s.location_review_source),...(parseWorksiteSet(s.worksite_set)?.points.map(p=>p.simc)??[])].filter((x):x is string=>x!==null));
const hasStored=(s:StoredWorksite)=>finite(s.latitude)&&finite(s.longitude)||!!parseWorksiteSet(s.worksite_set)?.points.length;
function compare(s:StoredWorksite,e:WorksiteEvidence):WorksiteAgentEvidence["comparison"]{
 if(!hasStored(s))return "not_stored";
 const storedIds=storedPointIds(s),id=simc(e.location_registry);
 if(e.location_review_status!=="located"||!id||!storedIds.size)return "not_comparable";
 return storedIds.has(id)?"same_locality":"other_locality";
}
export function recognizeTenderWorksite(documents:readonly FactDocument[],total:number|null,stored:StoredWorksite):WorksiteAgentResult{
 const selection=currentFactSeries(documents),latest=selection.latest.slice(0,FACT_DOCUMENT_SERIES_LIMIT);
 const passages=collectLocalDocumentPassages(latest),rows:WorksiteAgentEvidence[]=[],seen=new Set<string>();let limited=false;
 // Parse whole saved lines, preserving their exact source offsets. Passage
 // index supplies page labels; no invented page numbers.
 const pagesByDoc=new Map<string,typeof passages.passages>();
 for(const p of passages.passages){const a=pagesByDoc.get(p.documentId)??[];a.push(p);pagesByDoc.set(p.documentId,a);}
 const batches=latest.flatMap(d=>{
   const raw=d.content_excerpt;if(typeof raw!=="string"||!raw.trim())return [];
   const parsed=parseWorksiteStatements(raw,8),role=scopeDocumentRole(d.title),pageEvidence=pagesByDoc.get(d.id)??[];
   if(parsed.limited)limited=true;
   return [{d,raw,role,pageEvidence,rows:parsed.rows}];
 });
 let evaluated=0;
 outer:for(let index=0;index<8;index++)for(const batch of batches){
   const s=batch.rows[index];if(!s)continue;
   if(evaluated>=WORKSITE_AGENT_SCAN_LIMIT){limited=true;break outer;}evaluated++;
   const {d,raw,role,pageEvidence}=batch;
   if(role==="contract"&&s.kind!=="explicit"&&s.kind!=="area"||raw.slice(s.offset,s.offset+s.quote.length)!==s.quote)continue;
   const key=d.id+"\0"+fold(s.quote);if(seen.has(key))continue;seen.add(key);
   const p=pageEvidence.find(p=>p.offset<=s.offset&&p.offset+p.quote.length>=s.offset+s.quote.length);
   const sourceUrl=p?.sourceUrl??chatDocumentLink(d.source_url);
   let e:WorksiteEvidence;
   if(s.kind==="area"){
    e={work_location:s.value,location_review_status:"area",location_review_reason:"Wskazany obszar działania; brak pełnego wykazu miejsc, bez pojedynczej pinezki.",location_review_source:"zapisany wyciąg"};
   }else if(s.kind==="explicit"||s.kind==="narrative"){
    e=extractWorksite({title:"",scope:s.quote,officialPlaces:[s.value]});
   }else{
    e=extractWorksite({title:"",scope:s.quote});
   }
   const set=parseWorksiteSet(e.worksite_set);
   rows.push({id:d.id+":"+s.offset,documentId:d.id,title:d.title,version:d.version,page:p?.pageLabel??null,offset:s.offset,quote:s.quote,value:s.value,statementKind:s.kind,sourceUrl,
    result:{status:e.location_review_status,label:e.work_location??null,lat:e.latitude??null,lon:e.longitude??null,accuracyKm:e.location_accuracy_km??null,registry:e.location_registry??null,reason:e.location_review_reason,points:set?.points.map(p=>({label:p.label,simc:p.simc,accuracyKm:p.accuracy_km}))??[],unresolved:set?.unresolved??[]},comparison:compare(stored,e)});
 }
 const rank={explicit:0,area:1,narrative:2,parcel:3} as const;
 rows.sort((a,b)=>rank[a.statementKind]-rank[b.statementKind]||Number(b.result.status==="located")-Number(a.result.status==="located"));
 const evidence=rows.slice(0,WORKSITE_AGENT_LIMIT),reasons:string[]=[];
 if(total===null||total!==documents.length)reasons.push("Nie odczytano wszystkich wersji.");
 if(selection.ambiguous)reasons.push("Niejednoznaczne wersje serii: "+selection.ambiguous+".");
 if(selection.invalid)reasons.push("Nieprawidłowe identyfikatory lub wersje: "+selection.invalid+".");
 if(selection.latest.length>latest.length||passages.coverage.documentLimitReached)reasons.push("Limit liczby aktualnych serii.");
 if(passages.coverage.readable<latest.length)reasons.push("Nie wszystkie aktualne serie mają tekst.");
 if(passages.coverage.truncated||passages.coverage.passageLimitReached||limited||rows.length>evidence.length)reasons.push("Ograniczony odczyt tekstu, fragmentów lub kandydatur.");
 if(rows.some(r=>!r.sourceUrl))reasons.push("Niektóre dowody nie mają odsyłacza do źródła.");
 const partial=reasons.length>0,ids=new Set(rows.flatMap(r=>[simc(r.result.registry),...r.result.points.map(p=>p.simc)].filter((v):v is string=>v!==null)));
 return {method:"local_registry",status:partial?"partial":evidence.length?"evidence":"none",evidence,
  stored:{label:stored.work_location??null,status:stored.location_review_status??null,points:parseWorksiteSet(stored.worksite_set)?.points.length??(hasStored(stored)?1:0),accuracyKm:finite(stored.location_accuracy_km)?stored.location_accuracy_km:null},
  coverage:{versionsRead:documents.length,totalVersions:total,series:selection.series,readable:passages.coverage.readable,ambiguous:selection.ambiguous,invalid:selection.invalid,shown:evidence.length,found:rows.length,evaluated,partial,reasons},
  review:{same:rows.filter(r=>r.comparison==="same_locality").length,other:rows.filter(r=>r.comparison==="other_locality").length,candidate:rows.filter(r=>r.comparison==="not_stored"&&r.result.status==="located").length,unresolved:rows.filter(r=>r.result.status!=="located").length,namedLocalities:ids.size}};
}
