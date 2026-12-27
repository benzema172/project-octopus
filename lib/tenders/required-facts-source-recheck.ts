import 'server-only';
import type {createServiceSupabaseClient} from '../supabase/service';
import {fetchExactBzpNotice} from './bzp-recovery-live';
import {readExactBzpResponse} from './bzp-recovery';
import {officialNoticeUrl,readNoticePlanReference} from './notice-plan-references';
import {distanceKm,tenderScanDistance} from './policy';
import {reviewPatch,ORIGINAL_QUALIFIED_LOCATION_SOURCE} from './location-review';
import {parseLocalityQuery} from './geocode';
import {lookupRegistry} from './prng-registry';
import {noticeValuePatch} from './tender-value-enrichment';
import type {ScanSettings} from './run-scan';
import type {TenderFeedNotice} from './scanner';
export const REQUIRED_BZP_RECHECK_LIMIT=2;
const KIND='required_fact_source_checked';
const civil=(t:string)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const norm=(s:unknown)=>typeof s==='string'?s.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('pl-PL'):'';
const obj=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
type Db=ReturnType<typeof createServiceSupabaseClient>;
export type FactRecheckCase={id:string;source:string;external_id:string;reference:string;title:string;buyer:string;source_url:string;published_at:string;offer_deadline:string;latitude:number|null;longitude:number|null;location_accuracy_km:number|null;status:string;source_revision_published_at:string|null;location_review_source:string|null;location_review_status?:string;location_review_attempts?:number;work_location?:string|null;worksite_set?:unknown;value_pln?:number|null;planned_value_pln?:number|null};
export type FactRecheckEvent={tender_id:string;kind:string;detail:unknown;created_at:string};
const lacksAmount=(r:FactRecheckCase)=>r.value_pln==null&&r.planned_value_pln==null;
const needsLocation=(r:FactRecheckCase)=>r.status==='new'&&r.latitude===null&&r.longitude===null&&!r.worksite_set&&!r.location_review_source?.startsWith('ręczna ')&&['ambiguous','missing','pending','provider_error'].includes(r.location_review_status??'');
/** Share the existing two-original limit: one unresolved location and one
 * confirmed local case missing amount, with no new scan/cadence. */
export function selectRequiredBzpRechecks(rows:readonly FactRecheckCase[],events:readonly FactRecheckEvent[],settings:ScanSettings,now:Date,fresh:readonly TenderFeedNotice[]=[]){
 const freshIds=new Set(fresh.filter(n=>n.source==='bzp'&&!n.is_update).map(n=>n.external_id));
 const updated=new Set(fresh.filter(n=>n.source==='bzp'&&n.is_update).flatMap(n=>[n.prior_external_id,n.reference]));
 // Registry proximity is a scheduling hint only, never evidence of a location.
 // Prefer an unresolved name with at least one plausible local locality; do not
 // make a pin, infer the buyer's address or increase the two-request limit.
 const possibleLocal=(r:FactRecheckCase)=>Boolean(r.work_location&&lookupRegistry(r.work_location.split(',')[0].trim()).all.some(p=>p[6]!==null&&p[7]!==null&&distanceKm(settings.center_lat,settings.center_lon,p[6],p[7])<=Math.min(60,settings.radius_km)+10));
 const candidates=rows.filter(r=>r.source==='bzp'&&!r.source_revision_published_at&&!freshIds.has(r.external_id)&&!updated.has(r.external_id)&&!updated.has(r.reference)&&
  /^ocds-148610-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(r.reference)&&officialNoticeUrl(r.source_url,r.external_id)&&norm(r.title)&&norm(r.buyer)&&
  Number.isFinite(Date.parse(r.published_at))&&Date.parse(r.published_at)<now.valueOf()&&now.valueOf()-Date.parse(r.published_at)<60*86400000&&Date.parse(r.offer_deadline)>now.valueOf()&&
  (needsLocation(r)||lacksAmount(r)&&Boolean(r.location_review_source)&&r.latitude!==null&&r.longitude!==null&&r.location_accuracy_km!==null&&[r.latitude,r.longitude,r.location_accuracy_km].every(x=>typeof x==='number'&&Number.isFinite(x))&&r.location_accuracy_km>=0&&tenderScanDistance(distanceKm(settings.center_lat,settings.center_lon,r.latitude,r.longitude),Math.min(60,settings.radius_km),r.location_accuracy_km)==='inside')&&
  !events.some(e=>e.tender_id===r.id&&((!needsLocation(r)&&(e.kind==='tender_value_changed'||e.kind==='source_added'&&readNoticePlanReference(obj(e.detail).original_plan_reference)?.positionTitle))||e.kind===KIND&&(obj(e.detail).state==='matched'&&(!needsLocation(r)||obj(e.detail).location_reviewed===true)||Date.parse(e.created_at)>now.valueOf()-7*86400000))))
 .sort((a,b)=>Number(a.status==='new')-Number(b.status==='new')||Date.parse(a.offer_deadline)-Date.parse(b.offer_deadline)||a.id.localeCompare(b.id));
 const geo=candidates.find(r=>needsLocation(r)&&possibleLocal(r))??candidates.find(needsLocation);return [...(geo?[geo]:[]),...candidates.filter(r=>r!==geo)].slice(0,REQUIRED_BZP_RECHECK_LIMIT);
}
const pQualified=(query:string)=>{const q=parseLocalityQuery(query);return q&&q.qualifiers.some(x=>x.field==='commune'||x.field==='county')?q:null;};
export function validateRecheckedFact(row:FactRecheckCase,notice:TenderFeedNotice,sha:string,apiDeadline:string|undefined){
 if(notice.is_update||notice.source!=='bzp'||notice.external_id!==row.external_id||notice.reference!==row.reference||norm(notice.title.slice(0,350))!==norm(row.title)||norm(notice.buyer.slice(0,250))!==norm(row.buyer)||!notice.published_at||Date.parse(notice.published_at)!==Date.parse(row.published_at)||officialNoticeUrl(notice.source_url,notice.external_id)!==officialNoticeUrl(row.source_url,row.external_id)||!apiDeadline||Date.parse(apiDeadline)!==Date.parse(row.offer_deadline)||!notice.historical_offer_deadline||Date.parse(notice.historical_offer_deadline)!==Date.parse(apiDeadline)||!/^[a-f0-9]{64}$/.test(sha))return null;
 const plan=readNoticePlanReference(notice.official_plan_reference);
 return {state:'matched',source_url:notice.source_url,notice_external_id:notice.external_id,notice_title:row.title,notice_buyer_name:row.buyer,notice_published_at:notice.published_at,source_sha256:sha,official_amount_found:typeof notice.official_value_pln==='number',...(plan&&{original_plan_reference:plan})};
}
/** Already inside the single daily workspace scan claim, after a successful
 * BZP feed. At most two exact one-day GETs, no retry and stop on first failure;
 * no new search windows, no fake budget, no promotion of plan values. */
export async function recheckRequiredBzpFacts(input:{db:Db;workspaceId:string;settings:ScanSettings;now:Date;fresh:readonly TenderFeedNotice[];fetcher?:typeof fetch}){
 const {db,workspaceId,settings,now}=input;
 const summary={selected:0,checked:0,amountUpdated:0,locationUpdated:0,planReferences:0,unavailable:0,skippedIdentity:0};
 const selected=await db.from('tender_cases').select('id,source,external_id,reference,title,buyer,source_url,published_at,offer_deadline,latitude,longitude,location_accuracy_km,status,source_revision_published_at,location_review_source,location_review_status,location_review_attempts,work_location,worksite_set,value_pln,planned_value_pln').eq('workspace_id',workspaceId).eq('source','bzp').or('and(value_pln.is.null,planned_value_pln.is.null),and(status.eq.new,latitude.is.null,longitude.is.null,location_review_status.in.(ambiguous,missing,pending,provider_error))').is('worksite_set',null).is('source_revision_published_at',null).in('status',['new','observed','formal','detailed','priced']).gt('offer_deadline',now.toISOString()).order('offer_deadline',{ascending:true}).order('id',{ascending:true}).limit(100);
 if(selected.error)throw selected.error;
 const rows=(selected.data??[]) as unknown as FactRecheckCase[];
 const events:FactRecheckEvent[]=[];
 for(let i=0;i<rows.length;i+=40){const result=await db.from('tender_events').select('tender_id,kind,detail,created_at',{count:'exact'}).eq('workspace_id',workspaceId).in('tender_id',rows.slice(i,i+40).map(r=>r.id)).in('kind',['source_added','tender_value_changed',KIND]).limit(500);if(result.error||result.count!==result.data?.length)throw Error('Niekompletny odczyt dowodów oryginału.');events.push(...result.data as unknown as FactRecheckEvent[]);}
 const queue=selectRequiredBzpRechecks(rows,events,settings,now,input.fresh);summary.selected=queue.length;
 for(const row of queue){
  let original:ReturnType<typeof readExactBzpResponse>;
  try{const response=await fetchExactBzpNotice({number:row.external_id,day:civil(row.published_at)},'ContractNotice',input.fetcher??fetch,now);original=readExactBzpResponse(response,'ContractNotice');}
  catch{const ev=await db.from('tender_events').insert({workspace_id:workspaceId,tender_id:row.id,kind:KIND,detail:{state:'unavailable',source_url:row.source_url,notice_external_id:row.external_id}});if(ev.error)throw ev.error;summary.unavailable++;break;}
  const evidence=validateRecheckedFact(row,original.n,original.sha256,original.apiDeadline);
  if(!evidence){const ev=await db.from('tender_events').insert({workspace_id:workspaceId,tender_id:row.id,kind:KIND,detail:{state:'identity_or_revision_conflict',source_url:row.source_url,notice_external_id:row.external_id}});if(ev.error)throw ev.error;summary.skippedIdentity++;continue;}
  // Recheck identity and scope at the current DB revision, not the snapshot
  // selected before provider I/O. Value enrichment separately uses CAS and
  // protects manual clearing; the event is source evidence, never a user edit.
  const current=await db.from('tender_cases').select('id,source,external_id,reference,title,buyer,source_url,published_at,offer_deadline,source_revision_published_at,updated_at,value_pln,planned_value_pln,latitude,longitude,location_accuracy_km,location_review_source,location_review_status,location_review_attempts,work_location,worksite_set,status').eq('workspace_id',workspaceId).eq('id',row.id).maybeSingle();
  if(current.error)throw current.error;if(!current.data||current.data.source_revision_published_at||!validateRecheckedFact({...row,...current.data},original.n,original.sha256,original.apiDeadline)){summary.skippedIdentity++;continue;}
  const amount=noticeValuePatch(original.n,now);
  const currentRow={...row,...current.data};
  const n=original.n;
  const located=n.location_review_status==='located'&&typeof n.latitude==='number'&&typeof n.longitude==='number'&&typeof n.location_accuracy_km==='number'&&Boolean(n.location_registry);
  const area=n.location_review_status==='area'||n.location_review_status==='multi_site';
  const qualified=n.location_review_status==='pending'&&n.locality_query?pQualified(n.locality_query):null;
  const geometry=needsLocation(currentRow)&&n.work_location&&(located||area||qualified)?{
   ...reviewPatch(qualified?{...n,location_review_source:ORIGINAL_QUALIFIED_LOCATION_SOURCE,location_lookup_deferred:true}:n,now,currentRow.location_review_attempts??0),work_location:(qualified?n.locality_query!:n.work_location).slice(0,250),
   ...(located?{latitude:n.latitude,longitude:n.longitude,location_accuracy_km:n.location_accuracy_km,distance_km:tenderScanDistance(distanceKm(settings.center_lat,settings.center_lon,n.latitude!,n.longitude!),Math.min(60,settings.radius_km),n.location_accuracy_km!)==='inside'?distanceKm(settings.center_lat,settings.center_lon,n.latitude!,n.longitude!):null}:{latitude:null,longitude:null,location_accuracy_km:null,distance_km:null})
  }:null;
  let verifiedAmount:typeof amount=null;
  if(amount&&current.data.value_pln===null&&current.data.planned_value_pln===null&&current.data.updated_at){
   const edits=await db.from('tender_events').select('id').eq('workspace_id',workspaceId).eq('tender_id',row.id).eq('kind','tender_value_changed').limit(1);
   if(edits.error)throw edits.error;if(!edits.data?.length)verifiedAmount=amount;
  }
  if((geometry||verifiedAmount)&&current.data.updated_at){
   let update=db.from('tender_cases').update({...verifiedAmount,...geometry}).eq('workspace_id',workspaceId).eq('id',row.id).eq('updated_at',current.data.updated_at).is('source_revision_published_at',null);
   if(verifiedAmount)update=update.is('value_pln',null).is('planned_value_pln',null);
   if(geometry)update=update.eq('status','new').is('latitude',null).is('longitude',null).is('worksite_set',null);
   const saved=await update.select('id').maybeSingle();
   if(saved.error)throw saved.error;if(!saved.data){summary.skippedIdentity++;continue;}
   if(verifiedAmount){const audit=await db.from('tender_events').insert({workspace_id:workspaceId,tender_id:row.id,kind:'source_value_added',detail:verifiedAmount});if(audit.error)throw audit.error;summary.amountUpdated++;}
   if(geometry){const audit=await db.from('tender_events').insert({workspace_id:workspaceId,tender_id:row.id,kind:'location_enriched',detail:{source_url:row.source_url,origin:'exact_original_scope_review',source_sha256:original.sha256,work_location:geometry.work_location,location_review_status:geometry.location_review_status,location_registry:n.location_registry??null}});if(audit.error)throw audit.error;summary.locationUpdated++;}
  }
  const ev=await db.from('tender_events').insert({workspace_id:workspaceId,tender_id:row.id,kind:KIND,detail:{...evidence,location_reviewed:needsLocation(currentRow)}});if(ev.error)throw ev.error;
  summary.checked++;if(evidence.original_plan_reference)summary.planReferences++;
 }
 return summary;
}
