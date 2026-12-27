import {lotCaseAnchor,lotCaseRef,lotPart,lotViews,readLotBook,safeLotUrl,type LotCase,type LotDoc} from './market-lots';
import {validPurchaseDate} from './material-purchase-basis';
import {classifyTenderIndustries,type TenderIndustry} from './industries';
import {verifiedProfileCodes} from './cpv-profile-rules';
import {confirmedLocalSites,type BuyerCase} from './buyer-watch';
export const RENEWAL_KEY='contract_renewal_book',RENEWAL_LIMIT=48,RENEWAL_CASE_LIMIT=100;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const txt=(x:unknown,max:number,min=1):x is string=>typeof x==='string'&&x.trim()===x&&x.length>=min&&x.length<=max&&!/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const stamp=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(x)&&validPurchaseDate(x.slice(0,10))&&Number.isFinite(Date.parse(x));
const fold=(x:string)=>x.normalize('NFC').toLocaleLowerCase('pl-PL').replace(/\s+/gu,' ').trim();
const esc=(x:string)=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const literal=(q:string,x:string)=>new RegExp('(?<![\\p{L}\\p{N}])'+esc(fold(x))+'(?![\\p{L}\\p{N}])','u').test(fold(q));
const datePattern=(day:string)=>{const [y,m,d]=day.split('-');return '(?:'+day+'|'+d+'[./]'+m+'[./]'+y+'|'+Number(d)+'[./]'+Number(m)+'[./]'+y+')';};
const hasDay=(s:string,day:string)=>new RegExp('(?<![0-9])'+datePattern(day)+'(?![0-9])','u').test(s)&&[...s.matchAll(/(?<![0-9])(?:\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})(?![0-9])/gu)].length===1;
const warsawDay=(timestamp:string)=>Number.isFinite(Date.parse(timestamp))?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(timestamp)):null;
const civil=(x:unknown):x is string=>validPurchaseDate(x)&&x>='2000-01-01'&&x<='2100-12-31';
export function addContractMonths(start:string,months:number){if(!civil(start)||!Number.isInteger(months)||months<1||months>120)return null;const [y,m,d]=start.split('-').map(Number),end=new Date(Date.UTC(y,m-1+months+1,0)),last=end.getUTCDate();const day=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),Math.min(d,last))).toISOString().slice(0,10);return civil(day)?day:null;}
export function dayDifference(a:string,b:string){return civil(a)&&civil(b)?Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000):null;}
export type RenewalEvidence={sourceUrl:string;publishedAt:string;locator:string;quote:string;documentId:string|null;documentVersion:number|null};
export type RenewalMode='fixed'|'months'|'extension_unknown'|'indefinite'|'terminated'|'ambiguous';
export type RenewalValue={scope:string;scopeLabel:string;contractRef:string;signedDate:string;mode:RenewalMode;endDate:string|null;months:number|null;anchorDate:string|null;anchorKind:'signature'|'start'|null;recurrence:string;qualification:string|null;supersedes:string|null;evidence:RenewalEvidence};
export type RenewalRecord={id:string;value:RenewalValue;caseAnchor:string;recordedAt:string;recordedBy:string};
export type RenewalWithdrawal={id:string;target:string;reason:string;recordedAt:string;recordedBy:string};
export type RenewalBook={schema:1;records:RenewalRecord[];withdrawals:RenewalWithdrawal[]};
export type RenewalCase=LotCase&Pick<BuyerCase,'title'|'buyer'|'source'|'updated_at'|'original_cpv_codes'|'revision_key'|'work_location'|'latitude'|'longitude'|'location_accuracy_km'|'location_review_status'|'location_review_source'|'worksite_set'>&{lotBook:unknown;book:unknown};
export type RenewalContext={c:RenewalCase;docs:LotDoc[];docsComplete:boolean;cancelled:boolean;eventsComplete:boolean;wholeVerified:boolean;sourceChanges:string[]};
const uncertain={'extension_unknown':/(?:prawo opcji|opcja przedłużenia|możliwość przedłużenia|można przedłużyć|może zostać przedłużona|przedłużenie do uzgodnienia)/iu,'indefinite':/(?:czas nieokreślony|bezterminow)/iu,'terminated':/(?:umowę rozwiązano|rozwiązano umowę|umowa rozwiązana|umowa wygasła|odstąpiono od umowy|unieważniono umowę)/iu,'ambiguous':/(?:termin do uzgodnienia|termin nieustalony|termin uzależniony|do wyczerpania|do zakończenia|do odwołania)/iu};
const signature=/(?:data zawarcia umowy|data podpisania umowy|umowę zawarto|umowę podpisano|umowa zawarta dnia|umowa podpisana dnia)/iu;
const startLine=/(?:data rozpoczęcia obowiązywania umowy|umowa obowiązuje od|początek obowiązywania umowy)/iu;
const endLine=/(?:data zakończenia obowiązywania umowy|data końcowa umowy|umowa obowiązuje do|koniec obowiązywania umowy|termin obowiązywania umowy do|przedłużono umowę do|umowę przedłużono do)/iu;
const hypothetical=/(?:nie zawarto|nie podpisano|projekt umowy|planowane zawarcie|przewidywana data|w przypadku zawarcia|wzór umowy)/iu;
const conditional=/(?:nie później|co najmniej|co najwyżej|nie obowiązuje|nie zawarto|nie podpisano|planowan|przewidywan|szacowan|najpóźniej|nie wcześniej|warunkow|może|możliwość|opcja|do uzgodnienia)/iu;
function ev(raw:unknown):RenewalEvidence|null{
 if(!obj(raw)||!exact(raw,['sourceUrl','publishedAt','locator','quote','documentId','documentVersion'])||typeof raw.sourceUrl!=='string'||safeLotUrl(raw.sourceUrl)!==raw.sourceUrl||!stamp(raw.publishedAt)||!txt(raw.locator,120)||!txt(raw.quote,6000,30)||/@|\b(?:PESEL|telefon|e-mail|rachunek bankowy)\b/i.test(raw.quote)||!((raw.documentId===null&&raw.documentVersion===null)||(id(raw.documentId)&&Number.isSafeInteger(raw.documentVersion)&&Number(raw.documentVersion)>0)))return null;return raw as RenewalEvidence;
}
function readValue(raw:unknown):RenewalValue|null{
 if(!obj(raw)||!exact(raw,['scope','scopeLabel','contractRef','signedDate','mode','endDate','months','anchorDate','anchorKind','recurrence','qualification','supersedes','evidence'])||!(raw.scope==='whole'||id(raw.scope))||!txt(raw.scopeLabel,200)||!txt(raw.contractRef,150)||!civil(raw.signedDate)||!txt(raw.recurrence,1000,8)||!(raw.supersedes===null||id(raw.supersedes)))return null;
 const e=ev(raw.evidence);if(!e||!literal(e.quote,raw.contractRef)||!e.quote.includes(raw.recurrence)||!/(?:cykliczn|okresow|coroczn|regularn|powtarzaln)/iu.test(raw.recurrence)||/(?:niecykliczn|nie (?:są|jest|mają charakteru) (?:cykliczn|okresow)|jednorazow)/iu.test(raw.recurrence)||hypothetical.test(e.quote))return null;
 const lines=e.quote.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),signed=lines.filter(l=>signature.test(l));if(signed.length!==1||!hasDay(signed[0],raw.signedDate)||conditional.test(signed[0])||raw.signedDate>e.publishedAt.slice(0,10))return null;
 const noPeriod=raw.endDate===null&&raw.months===null&&raw.anchorDate===null&&raw.anchorKind===null;
 if(typeof raw.mode!=='string')return null;
 if(raw.mode==='fixed'||raw.mode==='months'){
  if(raw.qualification!==null||Object.values(uncertain).some(re=>re.test(e.quote)))return null;
  if(raw.mode==='fixed'){
   if(!civil(raw.endDate)||raw.endDate<raw.signedDate||raw.months!==null||raw.anchorDate!==null||raw.anchorKind!==null)return null;
   const ends=lines.filter(l=>endLine.test(l));if(ends.length!==1||!hasDay(ends[0],raw.endDate)||conditional.test(ends[0]))return null;
  }else{
   if(raw.endDate!==null||!civil(raw.anchorDate)||raw.anchorDate<raw.signedDate||!Number.isInteger(raw.months)||!addContractMonths(raw.anchorDate,Number(raw.months))||!['signature','start'].includes(String(raw.anchorKind)))return null;
   if(raw.anchorKind==='signature'&&raw.anchorDate!==raw.signedDate)return null;
   if(raw.anchorKind==='start'){const starts=lines.filter(l=>startLine.test(l));if(starts.length!==1||!hasDay(starts[0],raw.anchorDate)||conditional.test(starts[0]))return null;}
   const duration=lines.filter(l=>/(?:okres obowiązywania umowy|okres umowy|umowa obowiązuje przez)/iu.test(l));const n=Number(raw.months);
   const phrase=new RegExp('(?<![0-9])'+n+'\\s+miesi(?:ęcy|ące|ąc)\\b','iu');
   if(duration.length!==1||!phrase.test(duration[0])||[...duration[0].matchAll(/(?<![0-9])\d+\s+miesi(?:ęcy|ące|ąc)\b/giu)].length!==1||conditional.test(duration[0])||!(raw.anchorKind==='signature'?/od (?:dnia|daty) (?:zawarcia|podpisania) umowy/iu:/od (?:dnia|daty) rozpoczęcia obowiązywania umowy/iu).test(duration[0])||lines.some(l=>endLine.test(l)))return null;
  }
 }else{
  if(!Object.hasOwn(uncertain,raw.mode)||!noPeriod||!txt(raw.qualification,1000,8)||!e.quote.includes(raw.qualification)||!uncertain[raw.mode as keyof typeof uncertain].test(raw.qualification))return null;
 }
 return raw as RenewalValue;
}
export function readRenewalBook(raw:unknown):RenewalBook|null{
 if(raw==null)return {schema:1,records:[],withdrawals:[]};if(!obj(raw)||!exact(raw,['schema','records','withdrawals'])||raw.schema!==1||!Array.isArray(raw.records)||!Array.isArray(raw.withdrawals)||raw.records.length+raw.withdrawals.length>RENEWAL_LIMIT)return null;
 const withdrawals:RenewalWithdrawal[]=[];for(const w of raw.withdrawals){if(!obj(w)||!exact(w,['id','target','reason','recordedAt','recordedBy'])||!id(w.id)||!id(w.target)||!id(w.recordedBy)||!stamp(w.recordedAt)||!txt(w.reason,300,5)||withdrawals.some(x=>x.target===w.target||x.id===w.id))return null;withdrawals.push(w as RenewalWithdrawal);}
 const records:RenewalRecord[]=[];
 for(const a of raw.records){if(!obj(a)||!exact(a,['id','value','caseAnchor','recordedAt','recordedBy'])||!id(a.id)||!id(a.recordedBy)||!stamp(a.recordedAt)||!txt(a.caseAnchor,12000)||(records.some(r=>r.id===a.id)||withdrawals.some(w=>w.id===a.id)))return null;
 const v=readValue(a.value);if(!v||Date.parse(v.evidence.publishedAt)>Date.parse(a.recordedAt)||records.at(-1)&&Date.parse(a.recordedAt)<Date.parse(records.at(-1)!.recordedAt))return null;
 const prev=[...records].reverse().find(r=>r.value.scope===v.scope);
 const corrected=prev&&withdrawals.some(w=>w.target===prev.id&&w.recordedAt<=String(a.recordedAt));
 if(v.supersedes!==(prev?.id??null)||prev&&(!corrected&&(v.contractRef!==prev.value.contractRef||v.signedDate!==prev.value.signedDate||Date.parse(v.evidence.publishedAt)<=Date.parse(prev.value.evidence.publishedAt))||corrected&&Date.parse(v.evidence.publishedAt)<Date.parse(prev.value.evidence.publishedAt)))return null;
 const prior=[...new Map(records.map(r=>[r.value.scope,r])).values()];
 if(prior.some(r=>r.value.scope!==v.scope&&(r.value.scope==='whole'||v.scope==='whole')&&!withdrawals.some(w=>w.target===r.id&&w.recordedAt<=String(a.recordedAt))))return null;
 records.push({...a,value:v} as RenewalRecord);}
 if(withdrawals.some(w=>!records.some(r=>r.id===w.target&&r.recordedAt<=w.recordedAt)))return null;return {schema:1,records,withdrawals};
}
export function renewalScopes(ctx:RenewalContext){
 const lots=readLotBook(ctx.c.lotBook);if(!lots||!ctx.docsComplete||!ctx.eventsComplete)return [];
 const views=lotViews(lots,ctx.c,ctx.docs);
 if(!views.length)return [{key:'whole',label:'Całe zamówienie',current:!ctx.cancelled}];
 return views.flatMap(v=>v.definition.value.kind==='lot'?[{key:v.definition.id,label:v.definition.value.part,current:v.definitionCurrent&&!(v.resultCurrent&&v.result?.value.kind==='cancelled')}]:[]);
}
function current(v:RenewalValue,ctx:RenewalContext){
 const {c,docs,docsComplete,eventsComplete}=ctx,e=v.evidence,ref=lotCaseRef(c);
 if(!ref||!docsComplete||!eventsComplete||!literal(e.quote,ref)||!renewalScopes(ctx).some(s=>s.key===v.scope&&s.label===v.scopeLabel&&s.current))return false;
 if(v.scope==='whole'){if(!ctx.wholeVerified&&!/(?:umowa obejmuje całość zamówienia|umowa dotyczy całego zamówienia|zamówienie nie jest podzielone na części)/iu.test(e.quote)||/(?:część|pakiet|lot)\s+(?:nr\.?\s*)?\d+/iu.test(e.quote))return false;}
 else{const k=lotPart(v.scopeLabel);if(!k||!literal(e.quote,v.scopeLabel)||[...e.quote.matchAll(/(?:część|zadanie|pakiet|lot)\s+(?:nr\.?\s*)?([0-9]+[a-z]?)\b/giu)].some(m=>fold(m[1])!==k))return false;}
 if(c.offer_deadline&&(!warsawDay(c.offer_deadline)||v.signedDate<warsawDay(c.offer_deadline)!))return false;
 if(c.published_at&&(!warsawDay(c.published_at)||e.publishedAt.slice(0,10)<warsawDay(c.published_at)!)||c.source_revision_published_at&&(!warsawDay(c.source_revision_published_at)||e.publishedAt.slice(0,10)<warsawDay(c.source_revision_published_at)!))return false;
 if(e.documentId===null)return [safeLotUrl(c.source_url),safeLotUrl(c.procedure_url)].includes(e.sourceUrl);
 const d=docs.filter(d=>d.id===e.documentId&&d.version===e.documentVersion&&safeLotUrl(d.source_url)===e.sourceUrl);
 return d.length===1&&typeof d[0].content_excerpt==='string'&&d[0].content_excerpt.includes(e.quote)&&!docs.some(x=>x.title===d[0].title&&x.id!==d[0].id&&x.version>=d[0].version);
}
function renewalAnchor(ctx:RenewalContext){return JSON.stringify([lotCaseAnchor(ctx.c),ctx.c.revision_key,ctx.sourceChanges.slice().sort(),ctx.docs.map(d=>[d.id,d.version]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);}
export function appendRenewalRecord(book:RenewalBook,raw:unknown,ctx:RenewalContext,recordId:string,actor:string,at:string){
 if(!obj(raw)||!exact(raw,['value','confirmed'])||raw.confirmed!==true||book.records.length+book.withdrawals.length>=RENEWAL_LIMIT)return null;
 const v=readValue(raw.value);if(!v||!current(v,ctx))return null;
 return readRenewalBook({schema:1,records:[...book.records,{id:recordId,value:v,caseAnchor:renewalAnchor(ctx),recordedAt:at,recordedBy:actor}],withdrawals:book.withdrawals});
}
export function withdrawRenewalRecord(book:RenewalBook,target:unknown,reason:unknown,recordId:string,actor:string,at:string){
 if(!id(target)||!txt(reason,300,5)||!book.records.some(r=>r.id===target)||book.withdrawals.some(w=>w.target===target))return null;
 return readRenewalBook({...book,withdrawals:[...book.withdrawals,{id:recordId,target,reason,recordedAt:at,recordedBy:actor}]});
}
export type RenewalView={id:string;value:RenewalValue;end:string|null;basis:'explicit'|'calendar'|null;state:'current'|'stale'|'uncertain';places:{label:string;distance:number}[]|null;industries:TenderIndustry[]};
export function renewalViews(book:RenewalBook,ctx:RenewalContext,radius=60):RenewalView[]{
 const latest=[...new Map(book.records.map(r=>[r.value.scope,r])).values()],c=ctx.c;
 return latest.map(r=>{const v=r.value,valid=!book.withdrawals.some(w=>w.target===r.id)&&r.caseAnchor===renewalAnchor(ctx)&&current(v,ctx),end=valid?(v.mode==='fixed'?v.endDate:v.mode==='months'?addContractMonths(v.anchorDate!,v.months!):null):null;
 const codes=verifiedProfileCodes(c.original_cpv_codes,c.source,c.source_revision_published_at);
 // A lot gets its own title, not a sector inferred from unrelated lots.
 const definition=readLotBook(c.lotBook)?.records.find(x=>x.id===v.scope),title=definition?.value.kind==='lot'?definition.value.name+' '+definition.value.scope:c.title;
 return {id:r.id,value:v,end,basis:end?(v.mode==='fixed'?'explicit':'calendar'):null,state:!valid?'stale':end?'current':'uncertain',places:confirmedLocalSites(c,radius),industries:classifyTenderIndustries({title,cpv:v.scope==='whole'?codes:null})};});
}
export function renewalPriority(end:string|null,today:string,lead:number){const days=end?dayDifference(end,today):null;return days===null||!Number.isInteger(lead)||lead<1||lead>365?{days:null,label:'unknown' as const}: {days,label:days<0?'elapsed' as const:days<=lead?'attention' as const:'future' as const};}
