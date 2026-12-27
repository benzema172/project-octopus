import {warsawTime} from './scanner';
import {extractWorksite} from './worksite';
import {positivePln,type ValueBasis,type ValueKind} from './value';
import {externalLink} from './policy';
export const FACT_DOCUMENT_READ_LIMIT=150,FACT_DOCUMENT_SERIES_LIMIT=75,FACT_EXCERPT_CHAR_LIMIT=18000,FACT_CANDIDATE_LIMIT=60;
export type FactDocument={id:string;title:string;version:number;created_at?:string|null;source_url?:string|null;content_excerpt?:string|null};
export type DocumentFactCandidate={kind:'date'|'amount'|'location';documentId:string;title:string;version:number;source:string;quote:string;date?:string;amount?:number;basis?:ValueBasis;valueKind?:ValueKind;location?:{name:string;lat:number;lon:number;accuracy:number;registry:string}};
const norm=(s:string)=>s.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pl-PL');
const historical=/\b(?:przed zmianą|dotychczas|poprzedni|historyczn|nieaktualn|wariant|alternatyw|przykład|wstępn[ay])\p{L}*\b/iu;
const datePattern=/^(?:\d+(?:\.\d+){0,3}\.\)?\s*)?Termin składania ofert\s*[:–-]?\s*(?:(20\d{2})[-./](\d{1,2})[-./](\d{1,2})|(\d{1,2})[./-](\d{1,2})[./-](20\d{2}))\s*(?:[,]?\s*(?:godz\.?\s*)?)?(\d{2}:\d{2}(?::\d{2})?)\s*\.?$/iu;
const amountPattern=/^(?:\d+(?:\.\d+){0,3}\.\)?\s*)?(Szacunkowa wartość zamówienia|Wartość zamówienia|Kwota,? jaką zamawiający zamierza przeznaczyć na sfinansowanie zamówienia|Budżet zamawiającego)\s*(?:\(?\s*(netto|brutto)\s*\)?)?\s*[:–-]\s*(\d{1,12}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,3})(?:,(\d{2}))?\s*(?:PLN|zł)\s*(?:\(?\s*(netto|brutto)\s*\)?)?\s*\.?$/iu;
const locationPattern=/^(?:\d+(?:\.\d+){0,3}\.\)?\s*)?(?:Miejsce realizacji zamówienia|Miejsce wykonania robót|Adres inwestycji|Lokalizacja inwestycji|Miejsce robót)\s*[:–-]\s*(.{2,250})$/iu;
const pad=(s:string)=>s.padStart(2,'0');
function derived(quote:string):Omit<DocumentFactCandidate,'documentId'|'title'|'version'|'source'|'quote'>|null{
 if(historical.test(quote))return null;
 const d=datePattern.exec(quote);
 if(d){const day=`${d[1]??d[6]}-${pad(d[2]??d[5])}-${pad(d[3]??d[4])}`;const date=warsawTime(day,d[7]);return date?{kind:'date',date}:null;}
 const a=amountPattern.exec(quote);
 if(a){const basisText=a[2]?.toLowerCase()??a[5]?.toLowerCase();if(!basisText||a[2]&&a[5]&&a[2].toLowerCase()!==a[5].toLowerCase())return null;
  const amount=positivePln(a[3].replace(/[ \u00a0\u202f]/g,'')+(a[4]?'.'+a[4]:'')),basis=basisText==='netto'?'net':'gross',budget=/kwota|budżet/iu.test(a[1]);
  if(amount===null||budget&&basis!=='gross')return null;
  return {kind:'amount',amount,basis,valueKind:budget?'buyer_budget':'manual_verified'};
 }
 const l=locationPattern.exec(quote);
 if(l){const g=extractWorksite({title:'',officialPlaces:[l[1]]});if(g.location_review_status!=='located'||!g.work_location||g.latitude==null||g.longitude==null||g.location_accuracy_km==null||!g.location_registry||g.worksite_set)return null;
  return {kind:'location',location:{name:g.work_location,lat:g.latitude,lon:g.longitude,accuracy:g.location_accuracy_km,registry:g.location_registry}};
 }
 return null;
}
const candidateKey=(c:DocumentFactCandidate)=>c.kind==='date'?c.date:c.kind==='amount'?`${c.amount}:${c.basis}:${c.valueKind}`:`${c.location?.lat}:${c.location?.lon}:${c.location?.name}`;
export function detectDocumentFacts(documents:readonly FactDocument[],total:number|null){
 const versions=new Map<string,FactDocument>(),conflicts=new Set<string>();
 for(const row of documents){if(!row.id||!row.title?.trim()||!Number.isSafeInteger(row.version)||row.version<1)continue;const key=norm(row.title),prior=versions.get(key);if(!prior||prior.version<row.version){versions.set(key,row);conflicts.delete(key);}else if(prior.version===row.version&&(prior.id!==row.id||prior.content_excerpt!==row.content_excerpt))conflicts.add(key);}
 const latest=[...versions.entries()].filter(([k])=>!conflicts.has(k)).map(([,d])=>d),candidates:DocumentFactCandidate[]=[];let read=0,omitted=conflicts.size,limited=false;
 for(const doc of latest){const source=typeof doc.source_url==='string'?externalLink(doc.source_url):null;if(read>=FACT_DOCUMENT_SERIES_LIMIT||!source||!doc.content_excerpt?.trim()){omitted++;continue;}const excerpt=doc.content_excerpt.slice(0,FACT_EXCERPT_CHAR_LIMIT);if(excerpt.length<doc.content_excerpt.length)limited=true;read++;
  for(const raw of excerpt.split(/\r?\n/u)){const quote=raw.trim().replace(/\s+/gu,' ');if(quote.length<5||quote.length>500)continue;const candidate=derived(quote);if(!candidate)continue;const exact={...candidate,documentId:doc.id,title:doc.title,version:doc.version,source,quote};if(candidates.some(c=>c.documentId===exact.documentId&&c.kind===exact.kind&&candidateKey(c)===candidateKey(exact)&&c.quote===exact.quote))continue;if(candidates.length>=FACT_CANDIDATE_LIMIT){limited=true;break;}candidates.push(exact);}
 }
 const conflictTypes=(['date','amount','location'] as const).filter(k=>new Set(candidates.filter(c=>c.kind===k).map(candidateKey)).size>1);
 return {candidates,conflictTypes,coverage:{read,series:versions.size,omitted,versionsRead:documents.length,totalVersions:total,partial:limited||omitted>0||total===null||total!==documents.length}};
}
