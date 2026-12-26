import {organizationNip,organizationCandidates,organizationCandidateKey,readOrganizationBook,activeOrganizationLinks,type OrganizationObservation} from "./organization-register";
import {readNoticeFormalEvidence} from "./notice-formal";
import {observationPublication,MARKET_HISTORY_LIMIT} from "./market-chronology";
import {readLotBook,lotViews,lotCaseAnchor,lotCaseRef,safeLotUrl,type LotCase,type LotDoc} from "./market-lots";
import {validPurchaseDate} from "./material-purchase-basis";
import {money} from "./market-comparison";
import {tenderStatuses,canTransitionTender,type TenderStatus} from "./policy";
export const FUNNEL_KEY="bid_funnel_book",FUNNEL_CASE_LIMIT=100,FUNNEL_EVENT_LIMIT=1500,FUNNEL_BOOK_LIMIT=60;
export const FUNNEL_REASONS={scope:"Zakres robót",distance:"Odległość / logistyka",deadline:"Termin / moce przerobowe",formal:"Warunki formalne",experience:"Referencje / doświadczenie",price:"Cena / rentowność",resources:"Zasoby / podwykonawcy",strategy:"Decyzja biznesowa",other:"Inny udokumentowany powód",unknown:"Powód nieustalony"} as const;
export type Reason=keyof typeof FUNNEL_REASONS;
export type FunnelCase=LotCase&{title:string;buyer?:string|null;source:string;status:string;created_at:string;updated_at:string;formal_checklist?:unknown;book?:unknown;lots?:unknown;organizations?:unknown;offer?:unknown};
export type FunnelEvent=OrganizationObservation&{tender_id:string;kind:string;created_at:string};
export type FunnelRevision={tender_id:string;revision:number;created_at:string};
export type FunnelContext={case:FunnelCase;events:FunnelEvent[];revisions:FunnelRevision[];docs:LotDoc[];eventsComplete:boolean;revisionsComplete:boolean;docsComplete:boolean};
export type Submission={kind:"submission";scope:string;bidder:string;nip:string;submittedAt:string;receiptRef:string;legacy:boolean;supersedes:string|null;caseAnchor:string};
export type Decision={kind:"reason";scope:string;category:Reason;note:string;basis:"own_decision"|"documented_reason"|"unknown";target:"rejected"|"no_bid"|"loss";anchor:string|null;supersedes:string|null;caseAnchor:string};
export type Withdrawal={kind:"withdraw";target:string;note:string};
export type FunnelValue=Submission|Decision|Withdrawal;
export type FunnelRecord={id:string;value:FunnelValue;recordedAt:string;recordedBy:string};
export type FunnelBook={schema:1;records:FunnelRecord[]};
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const text=(x:unknown,max:number,min=1):x is string=>typeof x==="string"&&x===x.trim()&&x.length>=min&&x.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x)&&!/@|\b(?:PESEL|telefon|e-mail|rachunek bankowy)\b/i.test(x);
const time=(x:unknown)=>typeof x==="string"&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const norm=(s:string)=>s.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
const scope=(x:unknown):x is string=>x==="whole"||id(x);
const phase=(x:unknown):x is TenderStatus=>typeof x==="string"&&(tenderStatuses as readonly string[]).includes(x);
const statusLabel=(x:unknown)=>phase(x)?x:"unknown";
function ownKey(v:Submission|Decision){return v.kind==="submission"?`submission:${v.scope}`:`reason:${v.scope}:${v.target}`;}
function readValue(raw:unknown):FunnelValue|null{
 if(!obj(raw))return null;
 if(raw.kind==="withdraw")return exact(raw,["kind","target","note"])&&id(raw.target)&&text(raw.note,300)?raw as Withdrawal:null;
 if(!scope(raw.scope)||!(raw.supersedes===null||id(raw.supersedes))||!text(raw.caseAnchor,2500))return null;
 if(raw.kind==="submission")return exact(raw,["kind","scope","bidder","nip","submittedAt","receiptRef","legacy","supersedes","caseAnchor"])&&text(raw.bidder,220)&&typeof raw.nip==="string"&&organizationNip(raw.nip)===raw.nip&&time(raw.submittedAt)!==null&&text(raw.receiptRef,200,4)&&typeof raw.legacy==="boolean"?raw as Submission:null;
 if(raw.kind!=="reason"||!exact(raw,["kind","scope","category","note","basis","target","anchor","supersedes","caseAnchor"])||!Object.hasOwn(FUNNEL_REASONS,String(raw.category))||!text(raw.note,500)||!(raw.target==="rejected"||raw.target==="no_bid"||raw.target==="loss")||!(raw.basis==="own_decision"||raw.basis==="documented_reason"||raw.basis==="unknown")||!(raw.anchor===null||text(raw.anchor,120)))return null;
 if((raw.category==="unknown")!==(raw.basis==="unknown")||raw.target==="no_bid"&&raw.anchor!==null||raw.target!=="no_bid"&&raw.anchor===null||raw.target==="loss"&&raw.basis==="own_decision"||raw.target!=="loss"&&raw.basis==="documented_reason")return null;
 return raw as Decision;
}
function latest(book:FunnelBook,key:string){return [...book.records].reverse().find(r=>r.value.kind!=="withdraw"&&ownKey(r.value)===key);}
const withdrawn=(book:FunnelBook,r:FunnelRecord)=>book.records.some(x=>x.value.kind==="withdraw"&&x.value.target===r.id);
function active(book:FunnelBook){return book.records.filter(r=>r.value.kind!=="withdraw"&&latest(book,ownKey(r.value))?.id===r.id&&!withdrawn(book,r));}
export function readFunnelBook(raw:unknown):FunnelBook|null{
 if(raw==null)return {schema:1,records:[]};if(!obj(raw)||!exact(raw,["schema","records"])||raw.schema!==1||!Array.isArray(raw.records)||raw.records.length>FUNNEL_BOOK_LIMIT)return null;
 const b:FunnelBook={schema:1,records:[]};let prev=0;
 for(const x of raw.records){if(!obj(x)||!exact(x,["id","value","recordedAt","recordedBy"])||!id(x.id)||!id(x.recordedBy)||time(x.recordedAt)===null||time(x.recordedAt)!<prev||b.records.some(r=>r.id===x.id))return null;const v=readValue(x.value);if(!v)return null;prev=time(x.recordedAt)!;
  if(v.kind==="withdraw"){if(!active(b).some(r=>r.id===v.target))return null;}else if(v.supersedes!==(latest(b,ownKey(v))?.id??null)||v.kind==="submission"&&time(v.submittedAt)!>prev)return null;
  b.records.push({...x,value:v} as FunnelRecord);
 }return b;
}
function field(c:FunnelCase,key:string,projection:unknown){return obj(c.formal_checklist)?c.formal_checklist[key]:projection;}
export function funnelBook(c:FunnelCase){return readFunnelBook(field(c,FUNNEL_KEY,c.book));}
function legacyOffer(c:FunnelCase){const o=field(c,"offer_record",c.offer);return obj(o)&&typeof o.receipt==="string"&&o.receipt.trim().length>0&&time(o.submitted_at)!==null&&Number.isSafeInteger(o.revision)&&Number(o.revision)>0?{submittedAt:o.submitted_at as string,revision:Number(o.revision)}:null;}
function wholeCase(ctx:FunnelContext){const c=ctx.case,rows=ctx.events.filter(e=>e.kind==="source_added");if(!ctx.eventsComplete||c.source!=="bzp"||c.source_revision_published_at!==null||rows.length!==1||!/^\d{4}\/BZP \d{8}\/01$/.test(c.external_id??""))return false;const d=rows[0].detail;return obj(d)&&d.notice_external_id===c.external_id&&d.source_url===c.source_url&&time(d.notice_published_at)===time(c.published_at)&&time(c.published_at)!==null&&readNoticeFormalEvidence(d.original_formal_evidence)?.lots==="no";}
function latestEvent(ctx:FunnelContext,kind:string){const rows=ctx.events.filter(e=>e.kind===kind);if(!ctx.eventsComplete||!rows.length||rows.length>MARKET_HISTORY_LIMIT||rows.some(e=>!id(e.id)||!observationPublication(e.detail)))return null;const max=Math.max(...rows.map(e=>Date.parse(observationPublication(e.detail)!))),same=rows.filter(e=>Date.parse(observationPublication(e.detail)!)===max);return same.length===1?same[0]:null;}
function transitions(ctx:FunnelContext){return ctx.events.filter(e=>e.kind==="case_changed"&&id(e.id)&&obj(e.detail)&&phase(e.detail.from)&&phase(e.detail.to)&&e.detail.from!==e.detail.to&&canTransitionTender(e.detail.from,e.detail.to)&&time(e.created_at)!==null);}
function rejection(ctx:FunnelContext){const rows=transitions(ctx).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));return ctx.eventsComplete&&ctx.case.status==="rejected"&&rows.length&&obj(rows[0].detail)&&rows[0].detail.to==="rejected"&&rows.filter(x=>time(x.created_at)===time(rows[0].created_at)).length===1?rows[0]:null;}
function lotScope(ctx:FunnelContext){const b=readLotBook(field(ctx.case,"market_lot_book",ctx.case.lots));return b?lotViews(b,ctx.case,ctx.docsComplete?ctx.docs:[]):[];}
function identityNip(quote:string,name:string){const namePattern=new RegExp(`(?<![\\p{L}\\p{N}])${norm(name).replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}(?![\\p{L}\\p{N}])`,"u");const lines=quote.split(/\r?\n/).filter(l=>namePattern.test(norm(l)));if(lines.length!==1)return null;const matches=[...lines[0].matchAll(/\bNIP\s*[:=]?\s*([0-9](?:[0-9 -]*[0-9])?)/gi)];return matches.length===1?organizationNip(matches[0][1]):null;}
type Outcome={state:"win"|"loss"|"cancelled"|"unresolved";resultId:string|null;sourceUrl:string|null;winner:string|null;publishedAt:string|null};
const unresolved=():Outcome=>({state:"unresolved",resultId:null,sourceUrl:null,winner:null,publishedAt:null});
function result(ctx:FunnelContext,s:Submission,now:string):Outcome{
 const c=ctx.case;if(!readLotBook(field(c,"market_lot_book",c.lots)))return unresolved();if(s.caseAnchor!==lotCaseAnchor(c))return unresolved();const deadline=time(c.offer_deadline),submitted=time(s.submittedAt),asOf=time(now);
 if(deadline===null||submitted===null||asOf===null||submitted>deadline||submitted>asOf)return unresolved();
 if(s.scope!=="whole"){
  const v=lotScope(ctx).find(x=>x.definition.id===s.scope);if(!v?.definitionCurrent||!v.resultCurrent||!v.result)return unresolved();const r=v.result.value,e=r.evidence;
  if((r.kind!=="selected"&&r.kind!=="cancelled")||time(e.publishedAt)===null||time(e.publishedAt)!<deadline||time(e.publishedAt)!>asOf)return unresolved();
  const base={resultId:v.result.id,sourceUrl:e.sourceUrl,publishedAt:e.publishedAt};if(r.kind==="cancelled")return {...base,state:"cancelled",winner:null};
  const winnerNip=r.bidder?identityNip(e.quote,r.bidder):null;
  if(!winnerNip)return {...base,state:"unresolved",winner:r.bidder};return {...base,state:winnerNip===s.nip?"win":"loss",winner:r.bidder};
 }
 // An aggregate result must be explicitly a whole contract, not one of its lots.
 if(!wholeCase(ctx)||lotScope(ctx).length)return unresolved();const a=latestEvent(ctx,"market_award_logged"),o=latestEvent(ctx,"market_opening_logged"),d=a?.detail;
 if(!a||!obj(d)||!safeLotUrl(d.sourceUrl)||time(d.publishedAt)===null||time(d.publishedAt)!<deadline||time(d.publishedAt)!>asOf||ctx.events.some(e=>e.kind==="market_opening_logged")&&(!o||time(observationPublication(o.detail))!>time(d.publishedAt)!))return unresolved();
 const base={resultId:a.id,sourceUrl:safeLotUrl(d.sourceUrl),publishedAt:d.publishedAt as string};if(d.outcome==="cancelled")return {...base,state:"cancelled",winner:null};
 if(d.outcome!=="selected"||typeof d.bidder!=="string"||money(d.gross)===null||money(d.gross)!<=0)return unresolved();
 const ob=readOrganizationBook({organization_book:field(c,"organization_book",c.organizations)??{schema:1,events:[]}}),candidates=organizationCandidates(c,ctx.events.filter(e=>e.kind==="market_opening_logged"),ctx.events.filter(e=>e.kind==="market_award_logged"));
 const winner=candidates.candidates.find(x=>x.role==="award"&&x.eventId===a.id),links=ob&&winner?activeOrganizationLinks(ob).filter(l=>organizationCandidateKey(l.candidate)===organizationCandidateKey(winner)):[];
 const nip=links.length===1?links[0].identity.nip:null;const conflicting=ob&&winner&&activeOrganizationLinks(ob).some(l=>l.candidate.role==="opening"&&norm(l.candidate.name)===norm(winner.name)&&candidates.candidates.some(x=>organizationCandidateKey(x)===organizationCandidateKey(l.candidate))&&l.identity.nip&&l.identity.nip!==nip);if(!nip||conflicting)return {...base,state:"unresolved",winner:d.bidder};return {...base,state:nip===s.nip?"win":"loss",winner:d.bidder};
}
export function funnelCase(ctx:FunnelContext,now:string){
 const c=ctx.case,b=funnelBook(c),legacy=legacyOffer(c),lots=lotScope(ctx),scopeChoices=[{key:"whole",label:"Całe postępowanie (według potwierdzenia)",current:lots.length===0},...lots.filter(v=>v.definition.value.kind==="lot").map(v=>({key:v.definition.id,label:v.definition.value.kind==="lot"?`${v.definition.value.part} · ${v.definition.value.name}`:"",current:v.definitionCurrent}))];
 const valid=!!b&&!!readLotBook(field(c,"market_lot_book",c.lots)),records=b?active(b):[],subs=records.flatMap(r=>{const v=r.value;return v.kind==="submission"?[{id:r.id,scope:v.scope,bidder:v.bidder,submittedAt:v.submittedAt,legacy:v.legacy,current:v.caseAnchor===lotCaseAnchor(c)&&scopeChoices.some(x=>x.key===v.scope&&x.current),outcome:result(ctx,v,now)}]:[];});
 const current=subs.filter(s=>s.current),states=current.map(s=>s.outcome.state),whole=current.some(x=>x.scope==="whole"),conflict=whole&&current.length>1||current.length>0&&new Set(records.flatMap(r=>r.value.kind==="submission"?[r.value.nip]:[])).size>1;
 const outcome:Outcome["state"]|"mixed"=conflict||!states.length||subs.length!==current.length||states.includes("unresolved")?"unresolved":states.every(s=>s==="win")?"win":states.every(s=>s==="loss")?"loss":states.every(s=>s==="cancelled")?"cancelled":"mixed";
 const rejected=rejection(ctx),reasons=records.flatMap(r=>{const v=r.value;if(v.kind!=="reason")return [];const sub=current.find(x=>x.scope===v.scope),currentReason=v.caseAnchor===lotCaseAnchor(c)&&scopeChoices.some(x=>x.key===v.scope&&x.current)&&(v.target==="rejected"?v.scope==="whole"&&v.anchor===rejected?.id&&!legacy&&!subs.length:v.target==="no_bid"?!legacy&&!subs.some(s=>s.scope===v.scope||s.scope==="whole"||v.scope==="whole"):sub?.outcome.state==="loss"&&v.anchor===`${sub.id}:${sub.outcome.resultId}`);return [{id:r.id,...v,current:currentReason}];});
 const phases=[...new Set(transitions(ctx).map(e=>obj(e.detail)?e.detail.to:null).filter(phase))];
 const priced=ctx.revisions.some(r=>r.tender_id===c.id&&Number.isSafeInteger(r.revision)&&r.revision>0&&time(r.created_at)!==null&&time(r.created_at)!<=Date.parse(now));
 const noBid=!subs.length&&reasons.some(r=>r.current&&r.target==="no_bid"&&r.scope==="whole");
 return {id:c.id,title:c.title,createdAt:c.created_at,caseVersion:c.updated_at,caseRef:lotCaseRef(c),status:statusLabel(c.status),valid,partial:!ctx.eventsComplete||!ctx.revisionsComplete||!ctx.docsComplete||!valid,legacy,scopeChoices,submissions:subs,outcome,conflict,priced,everPriced:phases.includes("priced"),everRejected:phases.includes("rejected"),rejectionId:rejected?.id??null,noBid,reasons,history:b?.records.map(({recordedBy,...r})=>{void recordedBy;return r;})??[]};
}
export function appendFunnelRecord(ctx:FunnelContext,raw:unknown,eventId:string,actor:string,now:string){
 const c=ctx.case,b=funnelBook(c);if(!b||!id(eventId)||!id(actor)||time(now)===null||!obj(raw)||!exact(raw,["value","confirmed"])||raw.confirmed!==true||!obj(raw.value)||Object.hasOwn(raw.value,"caseAnchor"))return null;
 const v=readValue(raw.value.kind==="withdraw"?raw.value:{...raw.value,caseAnchor:lotCaseAnchor(c)});if(!v)return null;const view=funnelCase(ctx,now),act=active(b);
 if(v.kind==="withdraw"){if(!act.some(x=>x.id===v.target))return null;}
 else {if(!view.valid||!view.scopeChoices.some(x=>x.key===v.scope&&x.current)||b.records.length+act.length+2>FUNNEL_BOOK_LIMIT||v.supersedes!==(latest(b,ownKey(v))?.id??null))return null;
  const previous=latest(b,ownKey(v));if(previous&&!withdrawn(b,previous)&&previous.value.kind===v.kind&&Object.keys(v).filter(k=>k!=="supersedes").every(k=>(previous.value as unknown as Record<string,unknown>)[k]===(v as unknown as Record<string,unknown>)[k]))return null;
  if(v.kind==="submission"){
   const pub=time(c.published_at),d=time(c.offer_deadline),t=time(v.submittedAt);if(!view.caseRef||pub===null||d===null||t===null||t<pub||t>d||t>time(now)!||v.legacy&&(!view.legacy||time(view.legacy.submittedAt)!==t))return null;
   if(act.some(r=>r.value.kind==="submission"&&r.value.scope!==v.scope&&(v.scope==="whole"||r.value.scope==="whole"||r.value.nip!==v.nip)))return null;
  }else if(v.target==="rejected"){if(v.scope!=="whole"||v.anchor!==view.rejectionId||view.legacy||view.submissions.length)return null;}
  else if(v.target==="no_bid"){if(view.legacy||view.submissions.some(s=>s.scope===v.scope||s.scope==="whole"||v.scope==="whole"))return null;}
  else {const sub=view.submissions.find(s=>s.scope===v.scope&&s.current&&s.outcome.state==="loss");if(!sub||v.anchor!==`${sub.id}:${sub.outcome.resultId}`)return null;
   if(v.basis==="documented_reason"){const lot=lotScope(ctx).find(x=>x.definition.id===v.scope),event=ctx.events.find(e=>e.id===sub.outcome.resultId),source=v.scope==="whole"&&obj(event?.detail)&&typeof event.detail.note==="string"?event.detail.note:lot?.result?.value.evidence.quote;if(typeof source!=="string"||v.note.length<5||!source.includes(v.note))return null;}}
 }
 return readFunnelBook({schema:1,records:[...b.records,{id:eventId,value:v,recordedBy:actor,recordedAt:now}]});
}
export function cohortBoundary(day:string){if(!validPurchaseDate(day)||day<"2000-01-01"||day>"2199-12-31")return null;const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}),n=Date.parse(day+"T00:00:00Z"),matches=[1,2].map(h=>new Date(n-h*3600000)).filter(x=>fmt.format(x)===day+" 00:00");return matches.length===1?matches[0].toISOString():null;}
export function funnelReport(contexts:FunnelContext[],total:number|null,now:string){
 const unique=[...new Map(contexts.map(x=>[x.case.id,x])).values()],rows=unique.map(x=>funnelCase(x,now)),partial=total===null||total!==rows.length||rows.some(r=>r.partial)||unique.length!==contexts.length;
 const status:Record<string,number>={};for(const r of rows)status[r.status]=(status[r.status]??0)+1;
 const submitted=rows.filter(r=>r.submissions.length>0&&!r.conflict),counts={cases:rows.length,rejected:rows.filter(r=>r.rejectionId!==null).length,everRejected:rows.filter(r=>r.everRejected).length,noBid:rows.filter(r=>r.noBid).length,priced:rows.filter(r=>r.priced).length,everPriced:rows.filter(r=>r.everPriced).length,submitted:submitted.length,legacyUnscoped:rows.filter(r=>r.legacy&&!r.submissions.length).length,win:submitted.filter(r=>r.outcome==="win").length,loss:submitted.filter(r=>r.outcome==="loss").length,cancelled:submitted.filter(r=>r.outcome==="cancelled").length,mixed:submitted.filter(r=>r.outcome==="mixed").length,unresolved:submitted.filter(r=>r.outcome==="unresolved").length};
 const reasons:Record<string,number>={};for(const r of rows){const seen=new Set<string>();for(const x of r.reasons.filter(x=>x.current)){const k=x.target+":"+x.category;if(!seen.has(k)){seen.add(k);reasons[k]=(reasons[k]??0)+1;}}}
 const unrecorded={rejected:rows.filter(r=>r.rejectionId&&!r.reasons.some(x=>x.current&&x.target==="rejected")).length,loss:rows.filter(r=>r.submissions.some(s=>s.outcome.state==="loss"&&!r.reasons.some(x=>x.current&&x.target==="loss"&&x.scope===s.scope))).length};
 return {total,partial,counts,status,reasons,unrecorded,rows:rows.map(({history,...r})=>{void history;return r;}),asOf:now};
}
