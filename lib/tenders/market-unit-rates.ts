import {organizationCandidates,organizationCandidateKey,type OrganizationCandidate,type OrganizationCase,type OrganizationObservation} from "./organization-register";
import {validPurchaseDate} from "./material-purchase-basis";
import {money} from "./market-comparison";

export const MARKET_RATE_KEY="market_unit_rate_book",MARKET_RATE_HISTORY_LIMIT=80,MARKET_RATE_ACTIVE_LIMIT=40,MARKET_RATE_CASE_LIMIT=80,MARKET_RATE_COMPARE_LIMIT=24;
export const MARKET_RATE_UNITS=["m²","mb","m³","szt."] as const;
export type RateUnit=typeof MARKET_RATE_UNITS[number];
export const MARKET_RATE_BASES={net:"Netto",gross:"Brutto",unknown:"Podstawa nieustalona"} as const;
export const MARKET_RATE_COVERAGE={full:"Pełna cena ofertowa pozycji",materials_labor:"Materiał i robocizna",material:"Tylko materiał",labor:"Tylko robocizna",equipment:"Tylko sprzęt",unknown:"Zakres kosztów nieustalony"} as const;
type Basis=keyof typeof MARKET_RATE_BASES;type Coverage=keyof typeof MARKET_RATE_COVERAGE;
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const text=(x:unknown,max:number,min=1):x is string=>typeof x==="string"&&x===x.trim()&&x.length>=min&&x.length<=max&&!/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const fold=(x:string)=>x.normalize("NFC").toLocaleLowerCase("pl-PL").trim().replace(/\s+/gu," ");
const has=(q:string,x:string)=>fold(q).includes(fold(x));
const stamp=(x:unknown):x is string=>typeof x==="string"&&x.length<=40&&Number.isFinite(Date.parse(x));
const day=(x:unknown):x is string=>typeof x==="string"&&validPurchaseDate(x)&&x>="2000-01-01"&&x<="2199-12-31";
const localDay=(v:string)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(v));
function url(x:unknown):string|null{if(!text(x,1000))return null;try{const u=new URL(x);return u.protocol==="https:"&&!u.username&&!u.password&&u.hostname.includes(".")&&!u.port&&!/^(?:localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname)&&![...u.searchParams.keys()].some(k=>/token|secret|password|signature|session|auth|key/i.test(k))?u.href:null;}catch{return null;}}
export function marketUnit(x:unknown):RateUnit|null{
 if(typeof x!=="string")return null;
 const n=fold(x).replace(/\.$/,"");
 return /^(m²|m2|m\^2)$/.test(n)?"m²":/^(m³|m3|m\^3)$/.test(n)?"m³":/^(m|mb)$/.test(n)?"mb":n==="szt"?"szt.":null;
}
function numeric(x:unknown,mult:number,max:number){if(typeof x!=="number"||!Number.isFinite(x)||x<=0||x>max)return null;const p=Math.round(x*mult);return Number.isSafeInteger(p)&&Math.abs(x*mult-p)<=Math.max(1e-7,Number.EPSILON*x*mult*4)?p:null;}
export function unitLineCents(q:unknown,p:unknown){const qty=numeric(q,1000,1e9),c=money(p);if(qty===null||c===null||c<=0)return null;const total=(BigInt(qty)*BigInt(c)+500n)/1000n;return total<=BigInt(Number.MAX_SAFE_INTEGER)?Number(total):null;}
const token=/\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[,.]\d+)?|\d+(?:[,.]\d+)?/gu;
function numbers(q:string){return [...q.matchAll(token)].map(m=>Number(m[0].replace(/[ \u00a0\u202f]/gu,"").replace(",",".")));}
function quantityQuoted(q:string,qty:number,u:RateUnit){
 const pattern=/(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[,.]\d+)?|\d+(?:[,.]\d+)?)\s*(m²|m³|m\^2|m\^3|m2|m3|mb\.?|szt\.?|m\.?)(?![\p{L}\d])/giu;
 return [...q.matchAll(pattern)].some(m=>Number(m[1].replace(/[ \u00a0\u202f]/gu,"").replace(",","."))===qty&&marketUnit(m[2])===u);
}
function knownSpec(v:string){return !/^(?:brak|nieznan[eaey]|nieustalon[eaey]|n\/a|\?|-)$/iu.test(fold(v));}
export type MarketRateCase=OrganizationCase&{title:string;reference?:string|null;external_id?:string|null;offer_deadline?:string|null;source_revision_published_at?:string|null};
export type MarketRateDoc={id:string;title:string;version:number;source_url:string|null;content_excerpt:string|null};
export type RateAnchor=OrganizationCandidate&{role:"opening"|"award";eventId:string;publishedAt:string};
type Evidence={sourceUrl:string;sourceDay:string;locator:string;column:string;quote:string;documentId:string|null;documentVersion:number|null};
export type MarketRate={anchor:RateAnchor;caseRef:string;part:string;position:string;label:string;technology:string;material:string;dimensions:string;scope:string;unit:RateUnit;quantity:number;unitPrice:number;lineTotal:number;basis:Basis;coverage:Coverage;evidence:Evidence};
export type RateRecord={kind:"bind";id:string;rate:MarketRate;recordedAt:string;recordedBy:string};
type Revoke={kind:"revoke";id:string;target:string;reason:string;recordedAt:string;recordedBy:string};
export type MarketRateBook={schema:1;events:(RateRecord|Revoke)[]};
const rateKeys=["anchor","caseRef","part","position","label","technology","material","dimensions","scope","unit","quantity","unitPrice","lineTotal","basis","coverage","evidence"];
const fields=["caseRef","part","position","label","technology","material","dimensions","scope"] as const;
function readAnchor(x:unknown):RateAnchor|null{
 if(!obj(x)||!exact(x,["role","name","sourceUrl","eventId","publishedAt"])||!(x.role==="opening"||x.role==="award")||!text(x.name,250)||typeof x.sourceUrl!=="string"||url(x.sourceUrl)!==x.sourceUrl||!id(x.eventId)||!stamp(x.publishedAt))return null;return x as RateAnchor;
}
function readRate(x:unknown):MarketRate|null{
 if(!obj(x)||!exact(x,rateKeys)||!fields.every(k=>text(x[k],k==="label"?250:180))||!fields.filter(k=>!["caseRef","part","position"].includes(k)).every(k=>knownSpec(x[k] as string))||!Object.hasOwn(MARKET_RATE_BASES,String(x.basis))||!Object.hasOwn(MARKET_RATE_COVERAGE,String(x.coverage)))return null;
 const a=readAnchor(x.anchor),unit=marketUnit(x.unit),qty=numeric(x.quantity,1000,1e9),p=money(x.unitPrice),total=money(x.lineTotal),calc=unitLineCents(x.quantity,x.unitPrice),e=x.evidence;
 if(!a||unit===null||unit!==x.unit||qty===null||p===null||p<=0||total===null||total<=0||calc===null||Math.abs(total-calc)>1||!obj(e)||!exact(e,["sourceUrl","sourceDay","locator","column","quote","documentId","documentVersion"])||typeof e.sourceUrl!=="string"||url(e.sourceUrl)!==e.sourceUrl||!day(e.sourceDay)||e.sourceDay<localDay(a.publishedAt)||!text(e.locator,120)||!text(e.column,120)||!text(e.quote,2000,12)||/@|\b(?:PESEL|telefon|e-mail|rachunek bankowy)\b/i.test(e.quote))return null;
 if(!((e.documentId===null&&e.documentVersion===null)||(id(e.documentId)&&Number.isSafeInteger(e.documentVersion)&&Number(e.documentVersion)>0)))return null;
 const q=e.quote,nums=numbers(q);
 if(![...fields.map(k=>x[k] as string),a.name,e.column].every(v=>has(q,v))||!quantityQuoted(q,x.quantity as number,unit)||!nums.includes(x.unitPrice as number)||!nums.includes(x.lineTotal as number))return null;
 const net=/\bnetto\b/iu.test(e.column),gross=/\bbrutto\b/iu.test(e.column);
 if((x.basis==="net"&&(!net||gross))||(x.basis==="gross"&&(!gross||net))||(x.basis==="unknown"&&(net||gross)))return null;
 return x as unknown as MarketRate;
}
export function rateCaseRef(c:MarketRateCase){return c.reference?.trim()||c.external_id?.trim()||null;}
export function marketRateAnchors(c:MarketRateCase,opening:OrganizationObservation[],awards:OrganizationObservation[],asOf:string){
 const deadline=Date.parse(c.offer_deadline??""),revision=c.source_revision_published_at?Date.parse(c.source_revision_published_at):null,now=Date.parse(asOf);
 if(!Number.isFinite(deadline)||!Number.isFinite(now)||(revision!==null&&!Number.isFinite(revision)))return [];
 return organizationCandidates(c,opening,awards).candidates.flatMap(x=>{const a=readAnchor(x);return a&&Date.parse(a.publishedAt)>=deadline&&Date.parse(a.publishedAt)<=now&&(revision===null||Date.parse(a.publishedAt)>=revision)?[a]:[];});
}
export function rateLineIdentity(r:MarketRate){return JSON.stringify([fold(r.anchor.name),fold(r.part),fold(r.position)]);}
export function readMarketRateBook(raw:unknown):MarketRateBook|null{
 if(raw===undefined||raw===null)return {schema:1,events:[]};
 if(!obj(raw)||!exact(raw,["schema","events"])||raw.schema!==1||!Array.isArray(raw.events)||raw.events.length>MARKET_RATE_HISTORY_LIMIT)return null;
 const events:MarketRateBook["events"]=[],ids=new Set<string>(),active=new Map<string,RateRecord>();
 for(const e of raw.events){
  if(!obj(e)||!id(e.id)||ids.has(e.id)||!stamp(e.recordedAt)||!id(e.recordedBy))return null;ids.add(e.id);
  if(e.kind==="bind"&&exact(e,["kind","id","rate","recordedAt","recordedBy"])){
   const r=readRate(e.rate);if(!r||r.evidence.sourceDay>localDay(e.recordedAt)||active.has(rateLineIdentity(r)))return null;const record={...e,rate:r} as RateRecord;active.set(rateLineIdentity(r),record);events.push(record);
  }else if(e.kind==="revoke"&&exact(e,["kind","id","target","reason","recordedAt","recordedBy"])&&id(e.target)&&text(e.reason,300)){
   const r=[...active.values()].find(x=>x.id===e.target);if(!r)return null;active.delete(rateLineIdentity(r.rate));events.push(e as Revoke);
  }else return null;
 }
 return active.size<=MARKET_RATE_ACTIVE_LIMIT?{schema:1,events}:null;
}
export function activeMarketRates(b:MarketRateBook){const revoked=new Set(b.events.flatMap(e=>e.kind==="revoke"?[e.target]:[]));return b.events.filter((e):e is RateRecord=>e.kind==="bind"&&!revoked.has(e.id));}
export function rateCurrent(r:MarketRate,c:MarketRateCase,anchors:RateAnchor[],docs:MarketRateDoc[]){
 if(rateCaseRef(c)!==r.caseRef||!anchors.some(a=>organizationCandidateKey(a)===organizationCandidateKey(r.anchor)))return false;
 const e=r.evidence;
 if(e.documentId===null)return [r.anchor.sourceUrl,url(c.source_url),url(c.procedure_url)].includes(e.sourceUrl);
 const match=docs.filter(d=>d.id===e.documentId&&d.version===e.documentVersion&&url(d.source_url)===e.sourceUrl);
 return match.length===1&&typeof match[0].content_excerpt==="string"&&match[0].content_excerpt.includes(e.quote)&&!docs.some(d=>d.title===match[0].title&&d.id!==match[0].id&&d.version>=match[0].version);
}
export function appendMarketRate(book:MarketRateBook,raw:unknown,c:MarketRateCase,anchors:RateAnchor[],docs:MarketRateDoc[],eventId:string,actor:string,at:string){
 if(!obj(raw)||!exact(raw,["rate","confirmed"])||raw.confirmed!==true||!id(eventId)||!id(actor)||!stamp(at))return null;
 const r=readRate(raw.rate),active=activeMarketRates(book);
 if(!r||!rateCurrent(r,c,anchors,docs)||r.evidence.sourceDay>localDay(at)||active.length>=MARKET_RATE_ACTIVE_LIMIT||book.events.length+active.length+2>MARKET_RATE_HISTORY_LIMIT||active.some(x=>rateLineIdentity(x.rate)===rateLineIdentity(r)))return null;
 return readMarketRateBook({schema:1,events:[...book.events,{kind:"bind",id:eventId,rate:r,recordedBy:actor,recordedAt:at}]});
}
export function revokeMarketRate(book:MarketRateBook,target:string,reason:string,eventId:string,actor:string,at:string){
 if(!activeMarketRates(book).some(x=>x.id===target)||!text(reason,300)||book.events.length>=MARKET_RATE_HISTORY_LIMIT)return null;
 return readMarketRateBook({schema:1,events:[...book.events,{kind:"revoke",id:eventId,target,reason,recordedAt:at,recordedBy:actor}]});
}
export function comparableRateKey(r:MarketRate){
 return r.basis==="unknown"||r.coverage==="unknown"?null:JSON.stringify([r.unit,r.basis,r.coverage,...[r.label,r.technology,r.material,r.dimensions,r.scope].map(fold)]);
}
export type RateSample={caseId:string;title:string;record:RateRecord};
export function compareUnitRates(target:MarketRate,rows:RateSample[],partial:boolean){
 const key=comparableRateKey(target),matching=key===null?[]:rows.filter(x=>comparableRateKey(x.record.rate)===key),groups=new Map<string,RateSample[]>();
 for(const x of matching){const k=JSON.stringify([x.caseId,rateLineIdentity(x.record.rate)]),list=groups.get(k)??[];list.push(x);groups.set(k,list);}
 const uniqueCase=[...groups.values()].filter(x=>x.length===1).map(x=>x[0]),sourceGroups=new Map<string,RateSample[]>();
 for(const x of uniqueCase){const r=x.record.rate,k=JSON.stringify([r.evidence.sourceUrl,fold(r.caseRef),rateLineIdentity(r)]),list=sourceGroups.get(k)??[];list.push(x);sourceGroups.set(k,list);}
 // A duplicated case import or duplicate public document cannot increase the sample.
 const valid=[...sourceGroups.values()].filter(x=>x.length===1).map(x=>x[0]),values=valid.map(x=>money(x.record.rate.unitPrice)!).sort((a,b)=>a-b);
 const n=values.length,median=n?n%2?values[Math.floor(n/2)]:(values[n/2-1]+values[n/2])/2:null;
 return {rows:valid,matched:n,partial:partial||valid.length!==matching.length,distinctCases:new Set(valid.map(x=>x.caseId)).size,stats:n>=2&&!partial&&valid.length===matching.length?{min:values[0]/100,median:median!/100,max:values[n-1]/100}:null};
}
