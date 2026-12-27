import {lotCaseAnchor,lotCaseRef,lotPart,lotViews,readLotBook,safeLotUrl,type LotCase,type LotDoc} from './market-lots';
import {validPurchaseDate} from './material-purchase-basis';
export const WADIUM_BOOK_KEY='wadium_register_book',WADIUM_LIMIT=80,WADIUM_CASE_LIMIT=100;
export const WADIUM_FORMS=['cash','bank_guarantee','insurance_guarantee','parp_surety'] as const;
export type WadiumForm=typeof WADIUM_FORMS[number];
export type Scope={key:string;label:string};
export type WadiumEvidence={sourceUrl:string;publishedDate:string;locator:string;quote:string;documentId:string|null;documentVersion:number|null};
export type Proof={sha256:string;category:'transfer_credit'|'guarantee'|'refund_credit'|'retention'|'release'|'claim'|'extension'|'return_notice';size:number};
type Requirement={kind:'requirement';scope:Scope;amount:number;forms:WadiumForm[];requiredUntil:string|null;evidence:WadiumEvidence};
type Deposit={kind:'deposit';scope:Scope;form:WadiumForm;amount:number;day:string;validTo:string|null;proof:Proof};
type CashEvent={kind:'cash_return'|'cash_retained';target:string;day:string;amount:number;proof:Proof};
type GuaranteeEvent={kind:'guarantee_release'|'guarantee_claim';target:string;day:string;proof:Proof};
type Extension={kind:'extension';target:string;day:string;validTo:string;proof:Proof};
type CheckDate={kind:'check_date';target:string;date:string};
type ReturnDate={kind:'return_date';target:string;day:string;date:string;proof:Proof};
type Withdraw={kind:'withdraw';target:string;reason:'wrong_scope'|'wrong_value'|'duplicate'|'wrong_date'|'wrong_evidence'|'other'};
export type WadiumAction=Requirement|Deposit|CashEvent|GuaranteeEvent|Extension|CheckDate|ReturnDate|Withdraw;
export type WadiumRecord={id:string;recordedAt:string;recordedBy:string;anchor:string|null;action:WadiumAction};
export type WadiumBook={schema:1;records:WadiumRecord[]};
export type WadiumCase=LotCase&{title:string;buyer:string|null;source:string;revision_key:string|null;updated_at:string;book:unknown;lotBook:unknown};
export type WadiumContext={c:WadiumCase;docs:LotDoc[];docsComplete:boolean;eventsComplete:boolean;wholeVerified:boolean;sourceChanges:string[]};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const text=(x:unknown,max:number,min=1):x is string=>typeof x==='string'&&x.trim()===x&&x.length>=min&&x.length<=max&&!/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const civil=(x:unknown):x is string=>validPurchaseDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
const stamp=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&civil(x.slice(0,10))&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
export const warsawCivil=(s:string)=>Number.isFinite(Date.parse(s))?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s)):null;
const cents=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=100_000_000_000;
export function parseWadiumCents(s:string){const m=/^(0|[1-9]\d{0,9})(?:[,.](\d{1,2}))?$/.exec(s.trim());if(!m)return null;const n=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));return cents(n,0)?n:null;}
const forms=(v:unknown):v is WadiumForm[]=>Array.isArray(v)&&v.length<=WADIUM_FORMS.length&&v.every(x=>WADIUM_FORMS.includes(x))&&new Set(v).size===v.length;
const scope=(x:unknown):x is Scope=>obj(x)&&exact(x,['key','label'])&&(x.key==='whole'&&x.label==='Całe zamówienie'||uuid(x.key)&&text(x.label,100)&&lotPart(x.label)!==null);
const privateData=/@|\b(?:PESEL|NRB|IBAN|numer rachunku|rachunek bankowy|token|hasło|e-mail|telefon)\b|(?:\d[ \u00a0\u202f-]*){11,}/iu;
const fold=(x:string)=>x.normalize('NFC').toLocaleLowerCase('pl-PL').replace(/\s+/gu,' ').trim();
const esc=(x:string)=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const literal=(q:string,x:string)=>new RegExp('(?<![\\p{L}\\p{N}])'+esc(fold(x))+'(?![\\p{L}\\p{N}])','u').test(fold(q));
const datePattern=(day:string)=>{const [y,m,d]=day.split('-');return '(?:'+day+'|'+d+'[./]'+m+'[./]'+y+'|'+Number(d)+'[./]'+Number(m)+'[./]'+y+')';};
const hasDay=(s:string,day:string)=>new RegExp('(?<![0-9])'+datePattern(day)+'(?![0-9])','u').test(s)&&[...s.matchAll(/(?<![0-9])(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})(?![0-9])/gu)].length===1;
const formPatterns:Record<WadiumForm,RegExp>={cash:/\bpieniądz(?:u|ach|em)\b|\bprzelewem\b/iu,bank_guarantee:/gwarancj\p{L}* bankow\p{L}*/iu,insurance_guarantee:/gwarancj\p{L}* ubezpieczeniow\p{L}*/iu,parp_surety:/poręczeni\p{L}*[^\n]{0,160}(?:art\.?\s*6b|PARP)/iu};
const noWadium=/(?:nie wymaga(?: się)? (?:wniesienia |złożenia )?wadium|wadium (?:nie jest wymagane|nie obowiązuje)|zamawiający nie żąda wadium)/iu;
const wadiumLine=/(?:wadium|wadium w wysokości)/iu;
const monetary=/(?<![\d.,-])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[,.]\d{1,2})?|\d+(?:[,.]\d{1,2})?)\s*(?:zł(?:otych)?|PLN)(?!\p{L})/giu;
function requirementQuote(a:Requirement){
 const q=a.evidence.quote,ls=q.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),money=ls.filter(l=>wadiumLine.test(l)).flatMap(l=>[...l.matchAll(monetary)].map(m=>parseWadiumCents(m[1].replace(/[ \u00a0\u202f]/g,''))));
 if(a.amount===0)return ls.some(l=>/^(?:zamawiający )?(?:nie wymaga(?: się)? (?:wniesienia |złożenia )?wadium|nie żąda wadium|wadium (?:nie jest wymagane|nie obowiązuje))[.!]?$/iu.test(l))&&money.every(v=>v===0)&&a.forms.length===0&&a.requiredUntil===null;
 if(noWadium.test(q)||money.length!==1||money[0]!==a.amount||ls.filter(l=>wadiumLine.test(l)&&[...l.matchAll(monetary)].length).some(l=>/(?:do wysokości|co najmniej|maksymaln|opcjonaln|nie wymag|od .* do )/iu.test(l)))return false;
 if(a.forms.some(f=>!ls.some(l=>formPatterns[f].test(l))||ls.some(l=>formPatterns[f].test(l)&&/(?:nie dopuszcza|nie może|wyklucz|niedopuszcz|z wyjątkiem|nie akceptuje)/iu.test(l))))return false;
 if(a.requiredUntil!==null){const matches=ls.filter(l=>/(?:ważność wadium|wadium.{0,60}(?:ważne|ważność|utrzymuje)|termin związania ofertą)/iu.test(l)&&hasDay(l,a.requiredUntil!));if(matches.length!==1||/przewidywan|planowan|może|do uzgodnienia/iu.test(matches[0]))return false;}
 return true;
}
function evidence(x:unknown):x is WadiumEvidence{
 return obj(x)&&exact(x,['sourceUrl','publishedDate','locator','quote','documentId','documentVersion'])&&typeof x.sourceUrl==='string'&&safeLotUrl(x.sourceUrl)===x.sourceUrl&&civil(x.publishedDate)&&text(x.locator,120)&&!privateData.test(x.locator)&&text(x.quote,4000,15)&&!privateData.test(x.quote)&&((x.documentId===null&&x.documentVersion===null)||(uuid(x.documentId)&&Number.isSafeInteger(x.documentVersion)&&Number(x.documentVersion)>0));
}
function proof(x:unknown,category:Proof['category']):x is Proof{return obj(x)&&exact(x,['sha256','category','size'])&&typeof x.sha256==='string'&&/^[a-f0-9]{64}$/.test(x.sha256)&&!/^0+$/.test(x.sha256)&&x.category===category&&Number.isInteger(x.size)&&Number(x.size)>0&&Number(x.size)<=20*1024*1024;}
function action(x:unknown):WadiumAction|null{
 if(!obj(x))return null;
 if(x.kind==='requirement'&&exact(x,['kind','scope','amount','forms','requiredUntil','evidence'])&&scope(x.scope)&&cents(x.amount,0)&&forms(x.forms)&&(x.requiredUntil===null||civil(x.requiredUntil))&&evidence(x.evidence)){const a=x as Requirement;return requirementQuote(a)?a:null;}
 if(x.kind==='deposit'&&exact(x,['kind','scope','form','amount','day','validTo','proof'])&&scope(x.scope)&&WADIUM_FORMS.includes(x.form as WadiumForm)&&cents(x.amount)&&civil(x.day)&&(x.form==='cash'?x.validTo===null:x.validTo===null||civil(x.validTo)&&x.validTo>=x.day)&&proof(x.proof,x.form==='cash'?'transfer_credit':'guarantee'))return x as Deposit;
 if((x.kind==='cash_return'||x.kind==='cash_retained')&&exact(x,['kind','target','day','amount','proof'])&&uuid(x.target)&&civil(x.day)&&cents(x.amount)&&proof(x.proof,x.kind==='cash_return'?'refund_credit':'retention'))return x as CashEvent;
 if((x.kind==='guarantee_release'||x.kind==='guarantee_claim')&&exact(x,['kind','target','day','proof'])&&uuid(x.target)&&civil(x.day)&&proof(x.proof,x.kind==='guarantee_release'?'release':'claim'))return x as GuaranteeEvent;
 if(x.kind==='extension'&&exact(x,['kind','target','day','validTo','proof'])&&uuid(x.target)&&civil(x.day)&&civil(x.validTo)&&x.validTo>=x.day&&proof(x.proof,'extension'))return x as Extension;
 if(x.kind==='check_date'&&exact(x,['kind','target','date'])&&uuid(x.target)&&civil(x.date))return x as CheckDate;
 if(x.kind==='return_date'&&exact(x,['kind','target','day','date','proof'])&&uuid(x.target)&&civil(x.day)&&civil(x.date)&&proof(x.proof,'return_notice'))return x as ReturnDate;
 if(x.kind==='withdraw'&&exact(x,['kind','target','reason'])&&uuid(x.target)&&['wrong_scope','wrong_value','duplicate','wrong_date','wrong_evidence','other'].includes(String(x.reason)))return x as Withdraw;
 return null;
}
const isWithdrawn=(b:WadiumBook,id:string)=>b.records.some(r=>r.action.kind==='withdraw'&&r.action.target===id);
const live=(b:WadiumBook)=>b.records.filter(r=>r.action.kind!=='withdraw'&&!isWithdrawn(b,r.id));
const hasProof=(a:WadiumAction):a is Extract<WadiumAction,{proof:Proof}>=>'proof' in a;
const latestRequirement=(b:WadiumBook,s:string)=>b.records.filter(r=>r.action.kind==='requirement'&&r.action.scope.key===s).at(-1);
const latest=(b:WadiumBook,target:string,kind:WadiumAction['kind'])=>b.records.filter(r=>r.action.kind===kind&&'target' in r.action&&r.action.target===target).at(-1);
export type WadiumInstrument={id:string;scope:Scope;form:WadiumForm;amount:number;day:string;validTo:string|null;gap:boolean;returned:number;retained:number;cashOutstanding:number;guaranteeOutstanding:number;state:'open'|'settled'|'retained'|'released'|'claimed'|'expired_unverified';checkDate:string|null;returnDate:string|null;actualReturnDate:string|null;lastMovement:string|null;warnings:string[];proofHash:string};
export function instrumentViews(b:WadiumBook,today:string):WadiumInstrument[]{
 return live(b).flatMap(r=>{const a=r.action;if(a.kind!=='deposit')return [];
  const related=live(b).filter(x=>'target' in x.action&&x.action.target===r.id),cash=a.form==='cash',returned=related.reduce((n,x)=>n+(x.action.kind==='cash_return'?x.action.amount:0),0),retained=related.reduce((n,x)=>n+(x.action.kind==='cash_retained'?x.action.amount:0),0),terminal=related.filter(x=>x.action.kind==='guarantee_release'||x.action.kind==='guarantee_claim').at(-1);
  const ext=latest(b,r.id,'extension'),chk=latest(b,r.id,'check_date'),due=latest(b,r.id,'return_date');
  const validTo=ext?.action.kind==='extension'?(isWithdrawn(b,ext.id)?null:ext.action.validTo):a.validTo;
  let gap=false,prior=a.validTo;
  for(const x of b.records.filter(x=>x.action.kind==='extension'&&x.action.target===r.id)){if(x.action.kind!=='extension')continue;if(isWithdrawn(b,x.id)){prior=null;continue;}if(prior===null||x.action.day>prior)gap=true;prior=x.action.validTo;}
  const state=WadiumInstrumentState(cash,a.amount,returned,retained,terminal,validTo,today),warnings:string[]=[];
  if(!cash&&validTo===null)warnings.push('Ważność niepotwierdzona.');if(gap)warnings.push('Ciągłość ochrony niepotwierdzona.');if(state==='expired_unverified')warnings.push('Data ważności minęła; zwolnienie niepotwierdzone.');
  const returnDate=due?.action.kind==='return_date'&&!isWithdrawn(b,due.id)?due.action.date:null,checkDate=chk?.action.kind==='check_date'&&!isWithdrawn(b,chk.id)?chk.action.date:null;
  const lastReturn=related.filter(x=>x.action.kind==='cash_return').at(-1),lastMove=related.filter(x=>['cash_return','cash_retained','guarantee_release','guarantee_claim','extension'].includes(x.action.kind)).at(-1);
  return [{id:r.id,scope:a.scope,form:a.form,amount:a.amount,day:a.day,validTo,gap,returned,retained,cashOutstanding:cash?a.amount-returned-retained:0,guaranteeOutstanding:cash||terminal?0:a.amount,state,checkDate,returnDate,actualReturnDate:cash&&returned===a.amount&&lastReturn?.action.kind==='cash_return'?lastReturn.action.day:null,lastMovement:lastMove&&'day' in lastMove.action?lastMove.action.day:null,warnings,proofHash:a.proof.sha256}];
 });
}
function WadiumInstrumentState(cash:boolean,amount:number,returned:number,retained:number,terminal:WadiumRecord|undefined,validTo:string|null,today:string):WadiumInstrument['state']{
 if(cash)return returned+retained<amount?'open':retained>0?'retained':'settled';
 if(terminal?.action.kind==='guarantee_release')return 'released';if(terminal?.action.kind==='guarantee_claim')return 'claimed';return validTo&&validTo<today?'expired_unverified':'open';
}
function replayable(b:WadiumBook,r:WadiumRecord){
 const a=r.action,today=warsawCivil(r.recordedAt);if(!today)return false;
 const active=live(b);
 if(b.records.some(x=>x.id===r.id)||b.records.at(-1)&&b.records.at(-1)!.recordedAt>r.recordedAt)return false;
 if(a.kind==='withdraw'){
  const target=active.find(x=>x.id===a.target);if(!target)return false;
  if(target.action.kind==='deposit'&&active.some(x=>'target' in x.action&&x.action.target===target.id))return false;
  // Corrections of money movements must not invalidate subsequent movement chronology or totals.
  if(['cash_return','cash_retained','extension','guarantee_release','guarantee_claim'].includes(target.action.kind)&&'target' in target.action){const id=target.action.target;const after=active.slice(active.indexOf(target)+1).some(x=>'target' in x.action&&x.action.target===id&&['cash_return','cash_retained','extension','guarantee_release','guarantee_claim'].includes(x.action.kind));if(after)return false;}
  return true;
 }
 if('day' in a&&a.day>today||hasProof(a)&&active.some(x=>hasProof(x.action)&&x.action.proof.sha256===a.proof.sha256))return false;
 if(a.kind==='requirement'){
  if(a.evidence.publishedDate>today||a.requiredUntil!==null&&a.requiredUntil<a.evidence.publishedDate)return false;
  const old=latestRequirement(b,a.scope.key);
  if(old?.action.kind==='requirement'&&(a.evidence.publishedDate<old.action.evidence.publishedDate||!isWithdrawn(b,old.id)&&a.evidence.publishedDate===old.action.evidence.publishedDate))return false;
  const latestReq=[...new Map(b.records.filter(x=>x.action.kind==='requirement').map(x=>[(x.action as Requirement).scope.key,x])).values()];
  return !latestReq.some(x=>x.action.kind==='requirement'&&x.action.scope.key!==a.scope.key&&(x.action.scope.key==='whole'||a.scope.key==='whole')&&!isWithdrawn(b,x.id));
 }
 if(a.kind==='deposit'){
  const deposits=instrumentViews(b,today);
  // Avoid overlapping unresolved whole/lot funds; fully settled historical records remain distinct.
  return !deposits.some(x=>x.scope.key!==a.scope.key&&(x.scope.key==='whole'||a.scope.key==='whole')&&!['settled','retained','released'].includes(x.state));
 }
 const target=instrumentViews(b,today).find(x=>x.id===a.target);if(!target)return false;
 if(a.kind==='check_date'){const prev=latest(b,a.target,'check_date');return a.date>=target.day&&(!prev||prev.action.kind==='check_date'&&(a.date!==prev.action.date||isWithdrawn(b,prev.id)))&&target.state!=='settled'&&target.state!=='released'&&target.state!=='retained'&&target.state!=='claimed';}
 if(a.kind==='return_date'){const prev=latest(b,a.target,'return_date');return a.day>=target.day&&a.date>=target.day&&(!prev||prev.action.kind==='return_date'&&(a.day>prev.action.day||isWithdrawn(b,prev.id)&&a.day>=prev.action.day))&&target.state!=='settled'&&target.state!=='released'&&target.state!=='retained'&&target.state!=='claimed';}
 if(a.day<target.day||target.lastMovement!==null&&a.day<target.lastMovement)return false;
 if(a.kind==='cash_return'||a.kind==='cash_retained')return target.form==='cash'&&a.amount<=target.cashOutstanding;
 if(target.form==='cash'||target.state==='released'||target.state==='claimed'&&a.kind!=='guarantee_release')return false;
 if(a.kind==='extension')return target.validTo===null||a.validTo>target.validTo;
 return a.kind==='guarantee_release'||a.kind==='guarantee_claim';
}
export function readWadiumBook(raw:unknown):WadiumBook|null{
 if(raw==null)return {schema:1,records:[]};if(!obj(raw)||!exact(raw,['schema','records'])||raw.schema!==1||!Array.isArray(raw.records)||raw.records.length>WADIUM_LIMIT)return null;
 const b:WadiumBook={schema:1,records:[]};
 for(const x of raw.records){if(!obj(x)||!exact(x,['id','recordedAt','recordedBy','anchor','action'])||!uuid(x.id)||!uuid(x.recordedBy)||!stamp(x.recordedAt))return null;const a=action(x.action);if(!a||!(a.kind==='requirement'||a.kind==='deposit'?text(x.anchor,12000):x.anchor===null))return null;const r={...x,action:a} as WadiumRecord;if(!replayable(b,r))return null;b.records.push(r);}
 return b;
}
const anchor=(ctx:WadiumContext)=>JSON.stringify([lotCaseAnchor(ctx.c),ctx.c.revision_key,ctx.sourceChanges.slice().sort(),ctx.docs.map(d=>[d.id,d.version]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
export function wadiumScopes(ctx:WadiumContext){
 if(!ctx.docsComplete||!ctx.eventsComplete)return [];const lots=readLotBook(ctx.c.lotBook);if(!lots)return [];
 const views=lotViews(lots,ctx.c,ctx.docs);
 if(!views.length)return [{key:'whole',label:'Całe zamówienie'}];
 return views.flatMap(v=>v.definitionCurrent&&v.definition.value.kind==='lot'?[{key:v.definition.id,label:v.definition.value.part}]:[]);
}
function requirementCurrent(a:Requirement,ctx:WadiumContext){
 const {c}=ctx,e=a.evidence,ref=lotCaseRef(c);if(!ref||!wadiumScopes(ctx).some(s=>s.key===a.scope.key&&s.label===a.scope.label)||!literal(e.quote,ref))return false;
 if(a.scope.key==='whole'){
  if(!ctx.wholeVerified&&!/(?:zamówienie nie jest podzielone na części|zamawiający nie dopuszcza składania ofert częściowych|wadium dotyczy całego zamówienia)/iu.test(e.quote)||/(?:część|pakiet|lot)\s+(?:nr\.?\s*)?\d+/iu.test(e.quote))return false;
 }else if(!literal(e.quote,a.scope.label)||[...e.quote.matchAll(/(?:część|zadanie|pakiet|lot)\s+(?:nr\.?\s*)?([0-9]+[a-z]?)\b/giu)].some(m=>fold(m[1])!==lotPart(a.scope.label)))return false;
 if(c.published_at&&(!warsawCivil(c.published_at)||e.publishedDate<warsawCivil(c.published_at)!)||c.source_revision_published_at&&(!warsawCivil(c.source_revision_published_at)||e.publishedDate<warsawCivil(c.source_revision_published_at)!))return false;
 if(e.documentId===null)return [safeLotUrl(c.source_url),safeLotUrl(c.procedure_url)].includes(e.sourceUrl);
 const d=ctx.docs.filter(d=>d.id===e.documentId&&d.version===e.documentVersion&&safeLotUrl(d.source_url)===e.sourceUrl);
 return d.length===1&&typeof d[0].content_excerpt==='string'&&d[0].content_excerpt.includes(e.quote)&&!ctx.docs.some(x=>x.id!==d[0].id&&x.title===d[0].title&&x.version>=d[0].version);
}
export function requirementViews(b:WadiumBook,ctx:WadiumContext){
 const latest=[...new Map(b.records.filter(r=>r.action.kind==='requirement').map(r=>[(r.action as Requirement).scope.key,r])).values()];
 return latest.flatMap(r=>r.action.kind==='requirement'?[{id:r.id,action:r.action,state:isWithdrawn(b,r.id)?'withdrawn' as const:r.anchor===anchor(ctx)&&requirementCurrent(r.action,ctx)?'current' as const:'stale' as const}]:[]);
}
export function appendWadium(b:WadiumBook,raw:unknown,ctx:WadiumContext,id:string,actor:string,at:string):WadiumBook|null{
 if(!obj(raw)||!exact(raw,['action','confirmed'])||raw.confirmed!==true||b.records.length>=WADIUM_LIMIT)return null;const a=action(raw.action);if(!a)return null;
 if(a.kind==='requirement'&&!requirementCurrent(a,ctx))return null;
 if(a.kind==='deposit'){
  if(!wadiumScopes(ctx).some(s=>s.key===a.scope.key&&s.label===a.scope.label))return null;
  if(a.scope.key==='whole'&&!ctx.wholeVerified&&!requirementViews(b,ctx).some(r=>r.state==='current'&&r.action.scope.key==='whole'))return null;
 }
 return readWadiumBook({schema:1,records:[...b.records,{id,recordedBy:actor,recordedAt:at,anchor:a.kind==='requirement'||a.kind==='deposit'?anchor(ctx):null,action:a}]});
}
export function caseInstrumentViews(b:WadiumBook,ctx:WadiumContext,today:string){const currentAnchor=anchor(ctx),scopes=wadiumScopes(ctx);return instrumentViews(b,today).map(v=>{const recorded=b.records.find(r=>r.id===v.id);const stale=!recorded||recorded.anchor!==currentAnchor||!scopes.some(s=>s.key===v.scope.key&&s.label===v.scope.label);const contradictory=requirementViews(b,ctx).some(r=>r.state==='current'&&r.action.scope.key===v.scope.key&&r.action.amount===0&&(v.cashOutstanding>0||v.guaranteeOutstanding>0));return {...v,warnings:[...v.warnings,...(stale?['Źródło lub zakres zmieniły się po wniesieniu. Dowód historyczny pozostaje; nie potwierdza aktualnej zgodności.']:[]),...(contradictory?['Aktualne źródło wskazuje brak wadium, ale istnieje nierozliczone zabezpieczenie. Zweryfikuj rozbieżność.']:[])]};});}
export function wadiumAlerts(v:WadiumInstrument,today:string){
 if(v.state==='settled'||v.state==='retained'||v.state==='released'||v.state==='claimed')return [];
 const days=(day:string)=>Math.round((Date.parse(day+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/86400000);
 return [{kind:'return',day:v.returnDate},{kind:'check',day:v.checkDate},{kind:'validity',day:v.validTo}].flatMap(x=>x.day&&days(x.day)<=7?[{kind:x.kind,day:x.day,days:days(x.day)}]:[]);
}
export function wadiumPortfolio(rows:{caseId:string;title:string;book:WadiumBook}[],today:string,partial:boolean){
 const owners=new Map<string,Set<string>>();for(const row of rows)for(const r of live(row.book))if(hasProof(r.action)){const s=owners.get(r.action.proof.sha256)??new Set<string>();s.add(row.caseId);owners.set(r.action.proof.sha256,s);}
 const conflicts=new Set([...owners.values()].filter(s=>s.size>1).flatMap(s=>[...s]));
 const all=rows.flatMap(row=>instrumentViews(row.book,today).map(v=>{const {proofHash,...safe}=v;void proofHash;return {...safe,caseId:row.caseId,title:row.title,conflict:conflicts.has(row.caseId),alerts:wadiumAlerts(v,today)};}));
 const totals=partial||conflicts.size?null:{cashOutstanding:all.reduce((s,v)=>s+v.cashOutstanding,0),guaranteeOutstanding:all.reduce((s,v)=>s+v.guaranteeOutstanding,0),cashReturned:all.reduce((s,v)=>s+v.returned,0),cashRetained:all.reduce((s,v)=>s+v.retained,0),guaranteeClaimed:all.reduce((s,v)=>s+(v.state==='claimed'?v.amount:0),0)};
 return {rows:all.sort((a,b)=>Number(b.alerts.length>0)-Number(a.alerts.length>0)||a.day.localeCompare(b.day)||a.id.localeCompare(b.id)).slice(0,100),totals,partial:partial||all.length>100,conflictCases:conflicts.size,instrumentCount:all.length};
}
