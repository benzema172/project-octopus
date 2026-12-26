import {money} from "./market-comparison";
import {validPurchaseDate} from "./material-purchase-basis";
export const MARKET_LOT_KEY="market_lot_book",LOT_LIMIT=12,LOT_HISTORY_LIMIT=80,LOT_OFFER_LIMIT=30;
export type LotCase={id:string;reference:string|null;external_id:string|null;source_url:string|null;procedure_url:string|null;published_at:string|null;offer_deadline:string|null;source_revision_published_at:string|null};
export type LotDoc={id:string;title:string;version:number;source_url:string|null;content_excerpt:string|null};
export type LotEvidence={sourceUrl:string;publishedAt:string;locator:string;quote:string;documentId:string|null;documentVersion:number|null};
type Definition={kind:"lot";part:string;name:string;scope:string;supersedes:string|null;evidence:LotEvidence};
export type LotOffer={bidder:string;gross:number|null};
type Opening={kind:"opening";part:string;definitionId:string;supersedes:string|null;count:number|null;budgetGross:number|null;offers:LotOffer[];evidence:LotEvidence};
type Result={kind:"selected"|"cancelled";part:string;definitionId:string;supersedes:string|null;bidder:string|null;gross:number|null;reason:string|null;evidence:LotEvidence};
export type LotValue=Definition|Opening|Result;
export type LotRecord={id:string;value:LotValue;caseAnchor:string;recordedAt:string;recordedBy:string};
export type LotWithdrawal={id:string;target:string;reason:string;recordedAt:string;recordedBy:string};
export type LotBook={schema:1;records:LotRecord[];withdrawals:LotWithdrawal[]};
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const text=(x:unknown,max:number,min=1):x is string=>typeof x==="string"&&x===x.trim()&&x.length>=min&&x.length<=max&&!/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const fold=(x:string)=>x.normalize("NFC").toLocaleLowerCase("pl-PL").trim().replace(/\s+/gu," ");
const esc=(x:string)=>x.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const literal=(q:string,x:string)=>new RegExp(`(?<![\\p{L}\\p{N}])${esc(fold(x))}(?![\\p{L}\\p{N}])`,"u").test(fold(q));
const stamp=(x:unknown):x is string=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&validPurchaseDate(x.slice(0,10))&&Number.isFinite(Date.parse(x));
const partPattern=/(?:część|zadanie|pakiet|lot)\s+(?:nr\.?\s*)?((?:[0-9]+[a-z]?|[a-z])(?:[./-][a-z0-9]+)*)\b/giu;
export function lotPart(x:unknown){if(!text(x,60))return null;const m=[...x.matchAll(partPattern)];return m.length===1&&m[0][0]===x?fold(m[0][1]):null;}
function onePart(q:string,part:string){const k=lotPart(part),m=[...q.matchAll(partPattern)];return k!==null&&m.length>0&&m.every(x=>fold(x[1])===k)&&literal(q,part);}
export function safeLotUrl(x:unknown){if(!text(x,1000))return null;try{const u=new URL(x);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&u.hostname.includes(".")&&!/^(?:localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname)&&![...u.searchParams.keys()].some(k=>/token|secret|password|signature|session|auth|key/i.test(k))?u.href:null;}catch{return null;}}
const lines=(s:string)=>s.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
const amountPattern="(\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+(?:[,.]\\d+)?|\\d+(?:[,.]\\d+)?)";
function grossAmount(line:string,n:number){const re=new RegExp(`(?:\\bbrutto\\s*[:=]?\\s*${amountPattern}(?![\\d.,]|[ \\u00a0\\u202f]+\\d)|(?<![\\d.,-])(?<![-\\d][ \\u00a0\\u202f])${amountPattern}\\s*(?:zł|PLN)?\\s*brutto\\b)`,"giu");const values=[...line.matchAll(re)].map(m=>Number((m[1]??m[2]).replace(/[ \u00a0\u202f]/gu,"").replace(",",".")));return values.length===1&&money(values[0])===money(n);}

// A copied two-column source table is permitted only with an exact gross-price header
// and one explicit cell per bidder; a free-form row with several numbers is not evidence.
function quotedGrossTable(q:string){
 const rows=q.split(/\r?\n/),tables:LotOffer[][]=[];
 for(let i=0;i<rows.length;i++){
  const h=rows[i].split("\t").map(fold);if(h.length!==2||!/^(?:wykonawca|nazwa wykonawcy|nazwa firmy wykonawcy)$/.test(h[0])||!/^(?:cena|cena ofertowa|wartość oferty) brutto(?:\s*\[?(?:pln|zł)\]?)?$/.test(h[1]))continue;
  const table:LotOffer[]=[];for(let j=i+1;j<rows.length;j++){const row=rows[j].split("\t").map(v=>v.trim());if(row.length!==2||!text(row[0],220))break;const x=row[1];const m=new RegExp(`^${amountPattern}\\s*(?:zł|PLN)?$`,"iu").exec(x);const n=m?Number(m[1].replace(/[ \u00a0\u202f]/gu,"").replace(",",".")):null;if(!positive(n))break;table.push({bidder:row[0],gross:n});}if(table.length)tables.push(table);
 }
 return tables.length===1&&new Set(tables[0].map(o=>fold(o.bidder))).size===tables[0].length?tables[0]:[];
}
const grossLine=(line:string)=>/\bbrutto\b/iu.test(line)&&!(/\bnetto\b/iu.test(line));
const positive=(x:unknown):x is number=>money(x)!==null&&money(x)!>0;
function evidence(x:unknown):LotEvidence|null{if(!obj(x)||!exact(x,["sourceUrl","publishedAt","locator","quote","documentId","documentVersion"])||typeof x.sourceUrl!=="string"||safeLotUrl(x.sourceUrl)!==x.sourceUrl||!stamp(x.publishedAt)||!text(x.locator,120)||!text(x.quote,8000,15)||/@|\b(?:PESEL|telefon|e-mail|rachunek bankowy)\b/i.test(x.quote)||!((x.documentId===null&&x.documentVersion===null)||(id(x.documentId)&&Number.isSafeInteger(x.documentVersion)&&Number(x.documentVersion)>0)))return null;return x as LotEvidence;}
export function lotCaseRef(c:LotCase){return c.reference?.trim()||c.external_id?.trim()||null;}
export function lotCaseAnchor(c:LotCase){return JSON.stringify([lotCaseRef(c),safeLotUrl(c.source_url),safeLotUrl(c.procedure_url),c.published_at,c.offer_deadline,c.source_revision_published_at]);}
function evidenceCurrent(e:LotEvidence,c:LotCase,docs:LotDoc[]){
 if(e.documentId===null)return [safeLotUrl(c.source_url),safeLotUrl(c.procedure_url)].includes(e.sourceUrl);
 const d=docs.filter(d=>d.id===e.documentId&&d.version===e.documentVersion&&safeLotUrl(d.source_url)===e.sourceUrl);
 return d.length===1&&typeof d[0].content_excerpt==="string"&&d[0].content_excerpt.includes(e.quote)&&!docs.some(x=>x.id!==d[0].id&&x.title===d[0].title&&x.version>=d[0].version);
}
function readValue(raw:unknown):LotValue|null{
 if(!obj(raw)||lotPart(raw.part)===null||!(raw.supersedes===null||id(raw.supersedes)))return null;
 const e=evidence(raw.evidence);if(!e||!onePart(e.quote,raw.part as string))return null;
 const q=e.quote,ls=lines(q);
 if(raw.kind==="lot"&&exact(raw,["kind","part","name","scope","supersedes","evidence"])&&text(raw.name,200)&&text(raw.scope,1000,8)&&literal(q,raw.name)&&literal(q,raw.scope))return raw as Definition;
 if(!id(raw.definitionId))return null;
 if(raw.kind==="opening"&&exact(raw,["kind","part","definitionId","supersedes","count","budgetGross","offers","evidence"])){
  if(!(raw.count===null||Number.isSafeInteger(raw.count)&&Number(raw.count)>=0&&Number(raw.count)<=10000)||!Array.isArray(raw.offers)||raw.offers.length>LOT_OFFER_LIMIT||raw.count!==null&&Number(raw.count)<raw.offers.length||!(raw.budgetGross===null||positive(raw.budgetGross))||!/(?:otwarci[au]|otwarto ofert)/iu.test(q))return null;
  if(raw.count!==null){const counts=[...q.matchAll(/(?:liczba ofert|złożono ofert|wpłynęło ofert)\s*[:=]?\s*(\d+)(?![0-9.,])/giu)].map(m=>Number(m[1]));if(counts.length!==1||counts[0]!==raw.count)return null;}
  if(raw.budgetGross!==null){const budgets=ls.filter(l=>/\b(?:budżet|kwota przeznaczona)\b/iu.test(l)&&grossLine(l));if(budgets.length!==1||!grossAmount(budgets[0],raw.budgetGross as number))return null;}
  const names=new Set<string>();
  for(const o of raw.offers){if(!obj(o)||!exact(o,["bidder","gross"])||!text(o.bidder,220)||names.has(fold(o.bidder))||!(o.gross===null||positive(o.gross)))return null;names.add(fold(o.bidder));}
  // Every recorded bidder comes from its own line. Multiple named bidders on a line are ambiguous.
  const table=quotedGrossTable(q);
  for(const o of raw.offers as LotOffer[]){const bs=ls.filter(l=>literal(l,o.bidder)&&!(raw.offers as LotOffer[]).some(other=>other!==o&&literal(l,other.bidder)));if(bs.length!==1||o.gross!==null&&(!grossLine(bs[0])||!grossAmount(bs[0],o.gross))&&!table.some(t=>fold(t.bidder)===fold(o.bidder)&&t.gross===o.gross))return null;}
  return raw as Opening;
 }
 if((raw.kind==="selected"||raw.kind==="cancelled")&&exact(raw,["kind","part","definitionId","supersedes","bidder","gross","reason","evidence"])){
  if(raw.kind==="selected"){
   const selections=ls.filter(l=>/\b(?:wybrano|wybór|najkorzystniejsz[ąaej]|udzielono)(?![\p{L}])/iu.test(l));
   return text(raw.bidder,220)&&positive(raw.gross)&&raw.reason===null&&selections.length===1&&!/(?:nie wybrano|nie dokonano wyboru|unieważniono|unieważnia)/iu.test(q)&&literal(selections[0],raw.bidder)&&grossLine(selections[0])&&grossAmount(selections[0],raw.gross)?raw as Result:null;
  }
  return raw.bidder===null&&raw.gross===null&&text(raw.reason,500)&&literal(q,raw.reason)&&/\b(?:unieważniono|unieważnienie|unieważnia)\b/iu.test(q)&&!/(?:nie unieważniono|nie unieważnia|może unieważnić|wybrano|udzielono)/iu.test(q)?raw as Result:null;
 }
 return null;
}
function latest(records:LotRecord[],part:string,group:"lot"|"opening"|"result",definitionId?:string){return [...records].reverse().find(r=>lotPart(r.value.part)===lotPart(part)&&(group==="result"?["selected","cancelled"].includes(r.value.kind):r.value.kind===group)&&(r.value.kind==="lot"||r.value.definitionId===definitionId));}
const withdrawn=(book:LotBook,id:string)=>book.withdrawals.some(x=>x.target===id);
function sameSourceCorrection(book:LotBook,old:LotRecord,r:LotRecord){return withdrawn(book,old.id)&&r.value.evidence.sourceUrl===old.value.evidence.sourceUrl&&r.value.evidence.publishedAt===old.value.evidence.publishedAt;}
function validNext(book:LotBook,r:LotRecord){
 const v=r.value,records=book.records;if(book.withdrawals.some(x=>Date.parse(x.recordedAt)>=Date.parse(r.recordedAt))||records.some(x=>x.id===r.id)||book.withdrawals.some(x=>x.id===r.id)||book.records.length+book.withdrawals.length>=LOT_HISTORY_LIMIT||Date.parse(v.evidence.publishedAt)>Date.parse(r.recordedAt))return false;
 const current=latest(records,v.part,"lot");
 if(v.kind==="lot"){
  if(!current&&new Set(records.map(x=>lotPart(x.value.part))).size>=LOT_LIMIT)return false;
  if(v.supersedes!==(current?.id??null))return false;
  // A new document scope must explicitly replace the earlier definition. No equal-time contradictory evidence.
  return !current||Date.parse(v.evidence.publishedAt)>Date.parse(current.value.evidence.publishedAt)||sameSourceCorrection(book,current,r);
 }
 if(!current||withdrawn(book,current.id)||v.definitionId!==current.id||r.caseAnchor!==current.caseAnchor||v.part!==current.value.part||Date.parse(v.evidence.publishedAt)<Date.parse(current.value.evidence.publishedAt))return false;
 const prev=latest(records,v.part,v.kind==="opening"?"opening":"result",v.definitionId);
 if(v.supersedes!==(prev?.id??null)||prev&&Date.parse(v.evidence.publishedAt)<=Date.parse(prev.value.evidence.publishedAt)&&!sameSourceCorrection(book,prev,r))return false;
 const result=latest(records,v.part,"result",v.definitionId),opening=latest(records,v.part,"opening",v.definitionId);
 // No recording an opening after a result without an explicit new result correction; historical prior opening allowed.
 if(v.kind==="opening"&&result&&!withdrawn(book,result.id)&&Date.parse(v.evidence.publishedAt)>=Date.parse(result.value.evidence.publishedAt))return false;
 if(v.kind!=="opening"&&opening&&!withdrawn(book,opening.id)&&Date.parse(v.evidence.publishedAt)<Date.parse(opening.value.evidence.publishedAt))return false;
 return true;
}
export function readLotBook(raw:unknown):LotBook|null{
 if(raw===undefined||raw===null)return {schema:1,records:[],withdrawals:[]};
 if(!obj(raw)||!exact(raw,["schema","records","withdrawals"])||raw.schema!==1||!Array.isArray(raw.records)||!Array.isArray(raw.withdrawals)||raw.records.length+raw.withdrawals.length>LOT_HISTORY_LIMIT)return null;
 const b:LotBook={schema:1,records:[],withdrawals:[]}, pending:LotWithdrawal[]=[];
 for(const x of raw.withdrawals){if(!obj(x)||!exact(x,["id","target","reason","recordedAt","recordedBy"])||!id(x.id)||!id(x.target)||!text(x.reason,300)||!stamp(x.recordedAt)||!id(x.recordedBy)||pending.some(y=>y.id===x.id||y.target===x.target))return null;pending.push(x as LotWithdrawal);}
 const applyThrough=(at:number)=>{for(const x of pending.filter(x=>Date.parse(x.recordedAt)<=at&&!b.withdrawals.some(y=>y.id===x.id)&&b.records.some(y=>y.id===x.target))){if(!validWithdrawal(b,x))return false;b.withdrawals.push(x);}return true;};
 let prev=0;for(const r of raw.records){if(!obj(r)||!exact(r,["id","value","caseAnchor","recordedAt","recordedBy"])||!id(r.id)||!stamp(r.recordedAt)||!id(r.recordedBy)||!text(r.caseAnchor,2500)||Date.parse(r.recordedAt)<prev||pending.some(x=>x.id===r.id))return null;prev=Date.parse(r.recordedAt);if(!applyThrough(prev))return null;const v=readValue(r.value);if(!v)return null;const record={...r,value:v} as LotRecord;if(!validNext(b,record))return null;b.records.push(record);}
 if(!applyThrough(Infinity)||b.withdrawals.length!==pending.length)return null;return b;
}
function validWithdrawal(book:LotBook,x:LotWithdrawal){const found=book.records.find(r=>r.id===x.target);if(!found||withdrawn(book,x.target)||book.records.some(r=>r.id===x.id)||book.withdrawals.some(r=>r.id===x.id)||Date.parse(x.recordedAt)<Date.parse(found.recordedAt)||book.records.length+book.withdrawals.length>=LOT_HISTORY_LIMIT)return false;
 const v=found.value,d=latest(book.records,v.part,"lot");return v.kind==="lot"?d?.id===found.id:d?.id===v.definitionId&&latest(book.records,v.part,v.kind==="opening"?"opening":"result",v.definitionId)?.id===found.id;}
export function withdrawLotRecord(book:LotBook,target:unknown,reason:unknown,eventId:string,actor:string,at:string){if(!id(target)||!text(reason,300)||!id(eventId)||!id(actor)||!stamp(at))return null;const x:LotWithdrawal={id:eventId,target,reason,recordedBy:actor,recordedAt:at};return validWithdrawal(book,x)?readLotBook({schema:1,records:book.records,withdrawals:[...book.withdrawals,x]}):null;}
export function appendLotRecord(book:LotBook,raw:unknown,c:LotCase,docs:LotDoc[],eventId:string,actor:string,at:string){
 if(!obj(raw)||!exact(raw,["value","confirmed"])||raw.confirmed!==true||!id(eventId)||!id(actor)||!stamp(at))return null;
 const v=readValue(raw.value),ref=lotCaseRef(c);if(!v||!ref||!literal(v.evidence.quote,ref)||!evidenceCurrent(v.evidence,c,docs))return null;
 const pub=Date.parse(v.evidence.publishedAt),initial=Date.parse(c.published_at??""),rev=c.source_revision_published_at?Date.parse(c.source_revision_published_at):initial,deadline=Date.parse(c.offer_deadline??"");
 if(!Number.isFinite(initial)||!Number.isFinite(rev)||pub<Math.max(initial,rev)||pub>Date.parse(at))return null;
 if(v.kind!=="lot"){
  const d=book.records.find(r=>r.id===v.definitionId);if(!d||d.value.kind!=="lot"||!evidenceCurrent(d.value.evidence,c,docs)||!literal(v.evidence.quote,d.value.name)||!Number.isFinite(deadline)||pub<deadline)return null;
 }
 // Retain space to withdraw all latest, non-withdrawn entries; history never silently disappears.
 const active=new Set<string>();for(const p of new Set(book.records.map(r=>lotPart(r.value.part)))){const d=[...book.records].reverse().find(r=>lotPart(r.value.part)===p&&r.value.kind==="lot");if(!d||withdrawn(book,d.id))continue;active.add(d.id);for(const group of ["opening","result"] as const){const r=latest(book.records,d.value.part,group,d.id);if(r&&!withdrawn(book,r.id))active.add(r.id);}}
 if(book.records.length+book.withdrawals.length+active.size+2>LOT_HISTORY_LIMIT)return null;
 const r:LotRecord={id:eventId,value:v,caseAnchor:lotCaseAnchor(c),recordedAt:at,recordedBy:actor};if(!validNext(book,r))return null;
 return readLotBook({schema:1,records:[...book.records,r],withdrawals:book.withdrawals});
}
export function lotViews(book:LotBook,c:LotCase,docs:LotDoc[]){
 const parts=[...new Set(book.records.map(r=>lotPart(r.value.part)))],anchor=lotCaseAnchor(c);
 const current=(r:LotRecord|undefined)=>!!r&&!withdrawn(book,r.id)&&r.caseAnchor===anchor&&evidenceCurrent(r.value.evidence,c,docs);
 return parts.flatMap(part=>{const d=[...book.records].reverse().find(r=>lotPart(r.value.part)===part&&r.value.kind==="lot");if(!d||d.value.kind!=="lot")return [];
 const o=latest(book.records,d.value.part,"opening",d.id),r=latest(book.records,d.value.part,"result",d.id),definitionCurrent=current(d),openingCurrent=definitionCurrent&&current(o),resultCurrent=definitionCurrent&&current(r);
 const opening=openingCurrent&&o?.value.kind==="opening"?o.value:null,result=resultCurrent&&r&&(r.value.kind==="selected"||r.value.kind==="cancelled")?r.value:null;
 const complete=!!opening&&opening.count!==null&&opening.offers.length===opening.count&&opening.offers.every(x=>x.gross!==null),prices=(opening?.offers??[]).filter((x):x is {bidder:string;gross:number}=>x.gross!==null).sort((a,b)=>a.gross-b.gross);
 const ranked=prices.map(p=>({...p,rank:complete?1+prices.filter(x=>x.gross<p.gross).length:null}));
 const selectedInOpening=result?.kind==="selected"&&opening?opening.offers.some(x=>fold(x.bidder)===fold(result.bidder!)&&x.gross===result.gross):null;
 return [{definition:d,definitionCurrent,opening:o??null,openingCurrent,result:r??null,resultCurrent,complete,ranked,reportedCount:opening?.count??null,observedCount:opening?.offers.length??null,lowest:complete&&prices.length?prices[0].gross:null,highest:complete&&prices.length?prices.at(-1)!.gross:null,budgetGross:opening?.budgetGross??null,selectedInOpening}];});
}
