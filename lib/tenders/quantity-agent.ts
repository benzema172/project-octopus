import {documentInventory} from "./document-inventory";
import {amountContextLines} from "./amount-context";
import {collectLocalDocumentPassages} from "./local-document-semantic";
import {chatDocumentLink,type ChatDocument,CHAT_MAX_DOCUMENT_CHARS} from "./document-chat";
import type {EstimateRow} from "./estimates";

const fold=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const normalizedLabel=(s:string)=>fold(s).replace(/[\s\u00a0\u202f]+/gu," ").replace(/\s*[:;|–—-]+\s*$/u,"").trim();
type Unit={dimension:"length"|"area"|"volume"|"mass"|"count"|"set"|"hour";factor:number;canonical:string};
export function quantityUnit(s:string):Unit|null{
 const u=fold(s).replace(/\.$/,"").replace(/\s+/gu,"").replace(/\^([23])/g,"$1").replace(/²/g,"2").replace(/³/g,"3");
 if(/^(m|mb)$/.test(u))return {dimension:"length",factor:1,canonical:"m"};
 if(u==="km")return {dimension:"length",factor:1000,canonical:"m"};
 if(u==="m2")return {dimension:"area",factor:1,canonical:"m²"};
 if(u==="m3")return {dimension:"volume",factor:1,canonical:"m³"};
 if(u==="kg")return {dimension:"mass",factor:1,canonical:"kg"};
 if(u==="t")return {dimension:"mass",factor:1000,canonical:"kg"};
 if(u==="szt")return {dimension:"count",factor:1,canonical:"szt."};
 if(u==="kpl")return {dimension:"set",factor:1,canonical:"kpl."};
 if(u==="h"||u==="godz")return {dimension:"hour",factor:1,canonical:"h"};
 return null;
}
const UNIT="m²|m³|m\\^2|m\\^3|m2|m3|km|mb\\.?|m\\.?|kg|t|szt\\.?|kpl\\.?|godz\\.?|h";
const NUM="(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+(?:[,.]\\d{1,4})?|\\d+(?:[,.]\\d{1,4})?)";
const endQty=new RegExp(`^(.{5,350}?)(?:\\s*[|;–—]\\s*|\\s*[:=]\\s*)(?:ilość\\s*[:=]?\\s*|razem\\s*[:=]?\\s*)?(${NUM})\\s*(${UNIT})\\s*$`,"iu");
const labeledQty=new RegExp(`^(.{5,350}?)\\s+ilość\\s*[:=]\\s*(${NUM})\\s*(${UNIT})\\s*$`,"iu");
const excluded=/\b(?:od|do)\s+\d|\b(?:maksymaln\w*|minimaln\w*|okolo|orientacyjn\w*|przyklad\w*|lub|albo|nie dotyczy|referencj\w*|wykaz robot)\b/u;
const number=(s:string)=>Number(s.replace(/[ \u00a0\u202f]/gu,"").replace(",","."));
export type QuantityEvidence={id:string;documentId:string;title:string;version:number;page:number|null;offset:number;quote:string;sourceUrl:string|null;label:string;value:number;unit:string;normalized:Unit};
export type QuantityReview={row:Pick<EstimateRow,"id"|"label"|"quantity"|"unit"|"source"|"reference">;state:"quantity"|"unit"|"ambiguous"|"candidate"|"unknown_unit"; evidence:QuantityEvidence[];evidenceCount:number;delta:number|null;canonical:string|null};
export function reviewEstimateQuantities(documents:readonly ChatDocument[],rows:readonly EstimateRow[],history?:{total:number|null;partial:boolean}){
 const inv=documentInventory(documents,history),selected=inv.packages.flatMap(p=>p.latest&&p.type&&["project","boq","st","opz"].includes(p.type)?[{...p.latest,version:p.max!,kind:p.type}]:[]),pass=collectLocalDocumentPassages(selected);
 const map=new Map<string,typeof pass.passages>();for(const p of pass.passages){const a=map.get(p.documentId)??[];a.push(p);map.set(p.documentId,a);}
 const byLabel=new Map<string,QuantityEvidence[]>();let skipped=0,clipped=false;
 for(const d of selected.slice(0,75)){
  const raw=d.content_excerpt?.slice(0,CHAT_MAX_DOCUMENT_CHARS)??"";
  for(const l of amountContextLines(raw)){
   if(!l.amountEligible||l.text.includes("?")||l.quote.length>500||excluded.test(fold(l.text)))continue;
   const hit=endQty.exec(l.text)??labeledQty.exec(l.text);if(!hit)continue;
   // Position prefixes are display labels; a bare number does not identify a work across documents.
   const label=hit[1].replace(/^\s*(?:poz(?:ycja)?\.?\s*)?\d{1,5}[.):]\s+/iu,"").trim(),key=normalizedLabel(label);
   const v=number(hit[2]),u=quantityUnit(hit[3]);if(!u||!Number.isFinite(v)||v<=0||v>1e9||key.length<5||!/[\p{L}]/u.test(key)){skipped++;continue;}
   const a=byLabel.get(key)??[];if(a.length>=24){clipped=true;continue;}
   const p=map.get(d.id)?.find(p=>p.offset<=l.offset&&p.offset+p.quote.length>=l.offset+l.quote.length);
   a.push({id:d.id+":"+l.offset,documentId:d.id,title:d.title,version:d.version,page:p?.pageLabel??null,offset:l.offset,quote:l.quote,sourceUrl:p?.sourceUrl??chatDocumentLink(d.source_url),label,value:v,unit:hit[3],normalized:u});byLabel.set(key,a);
  }
 }
 const full=rows.filter(r=>r.applies_to.includes("full")&&!r.historical_deduction),rowLabels=new Map<string,number>();for(const r of full){const k=normalizedLabel(r.label);rowLabels.set(k,(rowLabels.get(k)??0)+1);}
 const results:QuantityReview[]=[];
 for(const r of full){
  const k=normalizedLabel(r.label),a=byLabel.get(k)??[];if(!a.length)continue;
  const u=quantityUnit(r.unit),first=a[0],sourceValues=new Set(a.map(e=>e.normalized.dimension+":"+(e.value*e.normalized.factor).toFixed(7))),conflict=sourceValues.size>1||(rowLabels.get(k)??0)>1;
  let state:QuantityReview["state"],delta:number|null=null,canonical:string|null=null;
  if(conflict)state="ambiguous";
  else if(!u||!Number.isFinite(r.quantity)||r.quantity<=0)state="unknown_unit";
  else if(u.dimension!==first.normalized.dimension)state="unit";
  else {canonical=u.canonical;const actual=r.quantity*u.factor,expected=first.value*first.normalized.factor;delta=actual-expected;if(Math.abs(delta)<=Math.max(1e-8,Math.abs(expected)*1e-9))delta=0;state=delta===0?"candidate":"quantity";}
  results.push({row:{id:r.id,label:r.label,quantity:r.quantity,unit:r.unit,source:r.source,reference:r.reference},state,evidence:a.slice(0,5),evidenceCount:a.length,delta,canonical});
 }
 results.sort((a,b)=>({unit:0,quantity:1,ambiguous:2,unknown_unit:3,candidate:4}[a.state]-{unit:0,quantity:1,ambiguous:2,unknown_unit:3,candidate:4}[b.state]));
 return {results:results.slice(0,100),matched:results.length,fullRows:full.length,readable:selected.filter(d=>d.content_excerpt?.trim()).length,series:selected.length,skipped,partial:inv.partial||pass.coverage.truncated>0||pass.coverage.passageLimitReached||pass.coverage.documentLimitReached||selected.length>75||clipped||results.length>100||results.some(r=>r.evidenceCount>5)||!selected.length};
}
