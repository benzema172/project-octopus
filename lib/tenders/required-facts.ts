import {classifyTenderValue,positivePln,type TenderValue} from './value';
import {classifyPlannedValue,type PlannedTenderValue} from './planned-value';
import {parseWorksiteSet} from './worksite-set';
import {externalLink} from './policy';
import {deadlineTimestamp,formatTenderDeadline} from './offer-review';
import type {PlanFactCandidate} from "./required-plan-evidence";
export const REQUIRED_FACT_LIMIT=500;
export const REQUIRED_FACT_FIELDS='id,title,reference,buyer,published_at,status,source,external_id,source_url,procedure_url,offer_deadline,source_revision_published_at,work_location,latitude,longitude,location_accuracy_km,location_review_status,location_review_source,worksite_set,value_pln,value_basis,value_kind,value_source_url,value_evidence,value_recorded_at,planned_value_pln,planned_value_plan_ref,planned_value_position,planned_value_source_url,planned_value_evidence,planned_value_recorded_at,planned_value_items';
export type RequiredFactCase=TenderValue&PlannedTenderValue&{id:string;title:string;reference?:string|null;buyer?:string|null;published_at?:string|null;status:string;source?:string|null;external_id?:string|null;source_url?:string|null;procedure_url?:string|null;offer_deadline?:string|null;source_revision_published_at?:string|null;work_location?:string|null;latitude?:number|null;longitude?:number|null;location_accuracy_km?:number|null;location_review_status?:string|null;location_review_source?:string|null;worksite_set?:unknown};
export type FactState='known'|'review'|'missing';
export type LocationFactKind='point'|'complete_set'|'partial_set'|'area'|'unverified';
export type RequiredFact={state:FactState;label:string;source?:string|null;amount?:number;basis?:'net'|'gross';kind?:'official'|'plan';locationKind?:LocationFactKind;date?:string;accuracy?:number};
export type CaseFacts={id:string;title:string;reference:string|null;status:string;date:RequiredFact;amount:RequiredFact;location:RequiredFact;complete:boolean};
const nonempty=(x:unknown):x is string=>typeof x==='string'&&!!x.trim();
const finite=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const link=(v:unknown)=>typeof v==='string'?externalLink(v):null;
export function requiredFacts(t:RequiredFactCase,candidate?:PlanFactCandidate):CaseFacts{
 const source=link(t.procedure_url)||link(t.source_url);
 const exact=deadlineTimestamp(t.offer_deadline),partialDate=nonempty(t.offer_deadline)&&formatTenderDeadline(t.offer_deadline,'')!=='';
 const date:RequiredFact=exact!==null?{state:source?'known':'review',label:source?'Termin zapisany ze wskazanym źródłem':'Termin bez źródła',date:t.offer_deadline!,source}:partialDate?{state:'review',label:'Data zapisana bez potwierdzonej godziny',date:t.offer_deadline!,source}:{state:nonempty(t.offer_deadline)?'review':'missing',label:nonempty(t.offer_deadline)?'Nieprawidłowy zapis terminu – sprawdź źródło':'Termin składania ofert nieustalony',source};
 const value=positivePln(t.value_pln),planned=positivePln(t.planned_value_pln);
 const amount:RequiredFact=classifyTenderValue(t)&&value!==null?{state:'known',label:t.value_kind==='buyer_budget'?'Budżet zamawiającego':t.value_kind==='official_estimate'?'Oszacowanie zamówienia':'Wartość potwierdzona ręcznie',amount:value,basis:t.value_basis!,kind:'official',source:t.value_source_url}:classifyPlannedValue(t)&&planned!==null?{state:'review',label:'Plan netto - nie potwierdza budżetu tego postępowania',amount:planned,basis:'net',kind:'plan',source:t.planned_value_source_url}:candidate&&value===null&&planned===null?{state:'review',label:`Odczytany plan BZP ${candidate.ref}, poz. ${candidate.position}, s. ${candidate.page} - wymaga potwierdzenia zakresu`,amount:candidate.amount,basis:'net',kind:'plan',source:candidate.source}:{state:value!==null||planned!==null?'review':'missing',label:value!==null||planned!==null?'Kwota bez pełnego potwierdzenia źródła':'Kwota nieujawniona lub nieodczytana',source};
 const set=parseWorksiteSet(t.worksite_set);
 let location:RequiredFact;
 if(t.worksite_set!=null){
  if(set?.completeness==='complete'){
   location={state:source?'known':'review',locationKind:'complete_set',label:set.points.map(p=>p.label).join(' · ')+(source?'':' – brak odnośnika źródłowego'),accuracy:Math.max(...set.points.map(p=>p.accuracy_km)),source};
  }else if(set){
   const places=set.points.map(p=>p.label).join(' · ');
   const missing=set.expected_count!==null?set.expected_count-set.points.length:null;
   location={state:'review',locationKind:'partial_set',label:(places||t.work_location||'Zestaw miejsc robót')+' – '+(missing!==null?missing+' miejsc do ustalenia':'niepełny zestaw, sprawdź zakres'),source};
  }else location={state:'review',locationKind:'unverified',label:'Niepotwierdzony zestaw miejsc robót',source};
 }else if(t.location_review_status==='area'&&nonempty(t.work_location)){
  location={state:'review',locationKind:'area',label:t.work_location+' – zakres obszarowy, bez dokładnej pinezki',source};
 }else if(nonempty(t.work_location)&&finite(t.latitude,49,55)&&finite(t.longitude,14,25)&&finite(t.location_accuracy_km,0,150)){
  const verified=t.location_review_status==='located'&&nonempty(t.location_review_source)&&!!source;
  location={state:verified?'known':'review',locationKind:verified?'point':'unverified',label:t.work_location,accuracy:t.location_accuracy_km,source};
 }else location={state:nonempty(t.work_location)?'review':'missing',locationKind:'unverified',label:nonempty(t.work_location)?t.work_location+' – miejsce robót do potwierdzenia':'Miejsce robót nieustalone',source};
 return {id:t.id,title:t.title,reference:t.reference??null,status:t.status,date,amount,location,complete:[date,amount,location].every(f=>f.state==='known')};
}
/** One presentation projection for cards, detail and decision controller.
 * Only supplement a missing amount from the same case's read-only plan evidence.
 * Do not replace an amount recorded in the current case with a cached plan. */
export function displayedRequiredFacts(tender:RequiredFactCase,detected?:CaseFacts):CaseFacts{
 const current=requiredFacts(tender);
 return detected?.id===tender.id&&detected.amount.kind==="plan"&&detected.amount.state==="review"&&detected.amount.amount!=null&&current.amount.state==="missing"
  ? {...current,amount:detected.amount,complete:false}:current;
}
export function summarizeRequiredFacts(rows:readonly RequiredFactCase[],count:number|null,candidates?:ReadonlyMap<string,PlanFactCandidate>){
 const cases=rows.map(row=>requiredFacts(row,candidates?.get(row.id))),partial=count===null||count!==cases.length;
 const counts={complete:cases.filter(c=>c.complete).length,date:cases.filter(c=>c.date.state!=='known').length,amount:cases.filter(c=>c.amount.state!=='known').length,location:cases.filter(c=>c.location.state!=='known').length};
 return {cases,counts,read:cases.length,total:count,partial};
}

/** Derive honest, mutually exclusive breakdowns of the same review counts.
 * A known plan is not a confirmed tender amount; a named area is not a missing locality. */
export function requiredFactBreakdown(cases:readonly CaseFacts[]){
 const amountReview=cases.filter(c=>c.amount.state!=='known');
 const amountPlan=amountReview.filter(c=>c.amount.kind==='plan'&&c.amount.amount!=null).length;
 const amountMissing=amountReview.filter(c=>c.amount.state==='missing').length;
 const locationReview=cases.filter(c=>c.location.state!=='known');
 const areaOrPartial=locationReview.filter(c=>c.location.locationKind==='area'||c.location.locationKind==='partial_set').length;
 const locationMissing=locationReview.filter(c=>c.location.state==='missing').length;
 return {amountPlan,amountMissing,amountUnverified:amountReview.length-amountPlan-amountMissing,areaOrPartial,locationMissing,locationUnverified:locationReview.length-areaOrPartial-locationMissing};
}
export type FactProjection={key:string;pages:ReadonlyMap<number,readonly CaseFacts[]>};
/** Retain already read pages only inside the same workspace and generation.
 * A refreshed page replaces its older version; the latest page wins overlaps. */
export function updateFactProjection(previous:FactProjection|null,key:string,page:number,rows:readonly CaseFacts[]):FactProjection{
 const pages=new Map(previous?.key===key?previous.pages:undefined);
 pages.delete(page);pages.set(page,rows);
 return {key,pages};
}
export function factsFromProjection(projection:FactProjection|null,key:string):ReadonlyMap<string,CaseFacts>{
 return new Map(projection?.key===key?[...projection.pages.values()].flatMap(rows=>rows.map(r=>[r.id,r] as const)):[]);
}
