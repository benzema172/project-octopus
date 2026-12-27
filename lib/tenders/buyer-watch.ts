import {buyerIdentityKey,readBuyerIdentity,sameBuyerName,validBuyerKey} from './buyer-identity';
import {activeOrganizationLinks,organizationCandidates,organizationCandidateKey,organizationRegistry,readOrganizationBook} from './organization-register';
import {publicNotice,publicId} from './public-access';
import {classifyTenderIndustries,isTenderIndustry,type TenderIndustry} from './industries';
import {verifiedProfileCodes} from './cpv-profile-rules';
import {distanceKm} from './policy';
import {worksiteRanges,parseWorksiteSet} from './worksite-set';
export const BUYER_WATCH_KIND='private_buyer_watch_changed';
export const BUYER_WATCH_LIMIT=8,BUYER_EVENT_LIMIT=500,BUYER_CASE_LIMIT=300,BUYER_ALERT_LIMIT=80;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const time=(x:unknown)=>typeof x==='string'&&x.length<=40&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(x)&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const stamp=(x:unknown):x is string=>time(x)!==null;
const nameOk=(v:unknown):v is string=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=250&&!/[@\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v);
const radiusOk=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=1&&x<=60;
const industryOk=(x:unknown):x is TenderIndustry[]=>Array.isArray(x)&&x.length>0&&x.length<=8&&x.every(isTenderIndustry)&&new Set(x).size===x.length;
export type BuyerWatch={key:string;name:string;radius:number;industries:TenderIndustry[];since:string};
export type BuyerAck={key:string;caseId:string;eventId:string;publishedAt:string};
type Action=({revision:number;action:'follow';at:string}&Omit<BuyerWatch,'since'>)|{revision:number;action:'unfollow';key:string;at:string}|({revision:number;action:'ack';at:string}&BuyerAck);
export type BuyerState={revision:number;watches:BuyerWatch[];acknowledged:BuyerAck[]};
export function readBuyerWatchHistory(rows:readonly {detail:unknown}[]):BuyerState|null{
 if(rows.length>BUYER_EVENT_LIMIT)return null;const actions:Action[]=[];
 for(const {detail:d} of rows){
  if(!obj(d)||!Number.isSafeInteger(d.revision)||Number(d.revision)<1||!stamp(d.at)||!validBuyerKey(d.key))return null;
  if(d.action==='follow'&&exact(d,['revision','action','key','at','name','radius','industries'])&&nameOk(d.name)&&radiusOk(d.radius)&&industryOk(d.industries))actions.push(d as Action);
  else if(d.action==='unfollow'&&exact(d,['revision','action','key','at']))actions.push(d as Action);
  else if(d.action==='ack'&&exact(d,['revision','action','key','at','caseId','eventId','publishedAt'])&&publicId(d.caseId)&&publicId(d.eventId)&&stamp(d.publishedAt))actions.push(d as Action);else return null;
 }
 actions.sort((a,b)=>a.revision-b.revision);const active=new Map<string,BuyerWatch>(),acknowledged:BuyerAck[]=[],seen=new Set<string>();let last=-Infinity;
 for(const [i,a] of actions.entries()){
  const at=time(a.at)!;if(a.revision!==i+1||at<last)return null;last=at;
  if(a.action==='follow'){if(active.has(a.key)||active.size>=BUYER_WATCH_LIMIT)return null;active.set(a.key,{key:a.key,name:a.name,radius:a.radius,industries:a.industries,since:a.at});}
  else if(a.action==='unfollow'){if(!active.delete(a.key))return null;}
  else {const w=active.get(a.key),k=JSON.stringify([a.key,a.caseId]);if(!w||seen.has(k)||time(a.publishedAt)!<=time(w.since)!||time(a.publishedAt)!>at)return null;seen.add(k);acknowledged.push({key:a.key,caseId:a.caseId,eventId:a.eventId,publishedAt:a.publishedAt});}
 }
 return {revision:actions.length,watches:[...active.values()],acknowledged};
}
export type BuyerCase={id:string;title:string;buyer:string|null;source:string|null;source_url:string|null;external_id:string|null;published_at:string|null;updated_at:string;revision_key:string|null;source_revision_published_at:string|null;offer_deadline:string|null;status:string;original_cpv_codes:unknown;work_location:string|null;latitude:number|null;longitude:number|null;location_accuracy_km:number|null;location_review_status:string|null;location_review_source:string|null;worksite_set:unknown;book:unknown};
export type BuyerSourceEvent={id:string;tender_id:string;kind:string;detail:unknown;actor_id:string|null;created_at:string};
export type BuyerGroup={key:string;name:string;sourceUrl:string;basis:'official'|'reviewed';caseId:string};
type Evidence={case:BuyerCase;event:BuyerSourceEvent;groups:BuyerGroup[];strict:boolean};
function original(c:BuyerCase,events:BuyerSourceEvent[]){
 const originals=events.filter(e=>e.kind==='source_added');if(originals.length!==1||!publicId(c.id)||!nameOk(c.buyer)||!stamp(c.published_at)||c.revision_key!==null||c.source_revision_published_at!==null||events.some(e=>e.kind==='source_change'||e.kind==='market_award_logged'))return null;
 const e=originals[0],d=e.detail;if(!obj(d)||!publicId(e.id)||!stamp(e.created_at)||d.source_url!==c.source_url||d.notice_external_id!=null&&d.notice_external_id!==c.external_id||d.notice_published_at!=null&&time(d.notice_published_at)!==time(c.published_at)||d.notice_buyer_name!=null&&!sameBuyerName(d.notice_buyer_name,c.buyer)||d.notice_title!=null&&d.notice_title!==c.title)return null;
 if(e.actor_id!==null&&!((c.source==='bzp'&&d.discovery==='bzp_exact_recovery'&&typeof d.json_sha256==='string'&&/^[a-f0-9]{64}$/.test(d.json_sha256))||(c.source==='ted'&&d.discovery==='ted_exact_recovery'&&typeof d.xml_sha256==='string'&&/^[a-f0-9]{64}$/.test(d.xml_sha256))))return null;
 const p=publicNotice({source:c.source,noticeNumber:c.external_id,title:c.title,officialUrl:c.source_url,publishedAt:new Date(c.published_at).toISOString()});if(!p)return null;
 const strict=d.notice_external_id===c.external_id&&time(d.notice_published_at)===time(c.published_at)&&d.discovery_queue==null&&d.deadline_evidence_revision==null;
 return {event:e,detail:d,strict,p};
}
/** Source event is public only; do not infer identity from a mutable title or name. */
export function buyerEvidence(cases:BuyerCase[],events:BuyerSourceEvent[],partial:boolean){
 const registry=organizationRegistry(cases.filter(c=>c.book!=null).map(c=>({id:c.id,title:c.title,book:c.book})),partial);
 const byCase=new Map<string,BuyerSourceEvent[]>();for(const e of events){const a=byCase.get(e.tender_id)??[];a.push(e);byCase.set(e.tender_id,a);}
 const records:Evidence[]=[];let unknown=0;
 for(const c of cases){const o=original(c,byCase.get(c.id)??[]);if(!o){unknown++;continue;}
  const auto=readBuyerIdentity(o.detail.original_buyer_identity),groups:BuyerGroup[]=[];
  if(auto&&o.strict&&sameBuyerName(auto.name,c.buyer)&&sameBuyerName(o.detail.notice_buyer_name,c.buyer)&&o.detail.notice_title===c.title&&((c.source==='bzp'&&auto.basis==='bzp-1.4')||(c.source==='ted'&&auto.basis==='ted-buyer-identifier')))groups.push({key:auto.key,name:auto.name,sourceUrl:o.p.officialUrl,basis:'official',caseId:c.id});
  const book=readOrganizationBook(c.book==null?{}:{organization_book:c.book});
  if(book&&!registry.partial){
   const candidate=organizationCandidates(c,[],[]).candidates.find(x=>x.role==='buyer'&&x.sourceUrl===o.p.officialUrl);
   const links=activeOrganizationLinks(book).filter(x=>candidate&&organizationCandidateKey(x.candidate)===organizationCandidateKey(candidate)&&registry.groups.some(g=>!g.conflict&&g.members.some(m=>m.caseId===c.id&&m.link.id===x.id)));
   if(links.length===1){const i=links[0].identity;const manualKey=i.regon?buyerIdentityKey('REGON',i.regon):buyerIdentityKey('NIP',i.nip);
    // Do not collapse a local REGON-14 branch into a parent NIP or REGON-9.
    if(manualKey&&(!auto||auto.key===manualKey||(auto.scheme==='REGON'?i.regon===auto.identifier:i.nip===auto.identifier)&&i.regon?.length!==14)){
     if(!groups.some(g=>g.key===manualKey))groups.push({key:manualKey,name:i.name,sourceUrl:i.sourceUrl,basis:'reviewed',caseId:c.id});
    }else if(auto)groups.length=0; // conflicting reviewed identifier; no silent choice
   }
  }
  if(!groups.length){unknown++;continue;}records.push({case:c,event:o.event,groups,strict:o.strict});
 }
 const groups=[...new Map(records.flatMap(r=>r.groups).map(g=>[g.key,g])).values()].sort((a,b)=>a.name.localeCompare(b.name,'pl')||a.key.localeCompare(b.key));
 return {records,groups,unknown,partial:partial||registry.partial};
}
export function confirmedLocalSites(c:Pick<BuyerCase,"worksite_set"|"location_review_status"|"location_review_source"|"work_location"|"latitude"|"longitude"|"location_accuracy_km">,radius:number){
 const center={center_lat:52.808,center_lon:17.199,radius_km:radius};
 if(c.worksite_set!=null){const set=parseWorksiteSet(c.worksite_set),r=worksiteRanges(c.worksite_set,center);if(!set||r.worksite_range!=='all_inside'||set.points.some((p,i)=>!p.source?.trim()||!p.registry?.trim()||r.worksite_point_ranges[i].distance_km+p.accuracy_km>=radius))return null;return r.worksite_point_ranges.map(p=>({label:p.label,distance:p.distance_km}));}
 if(c.location_review_status!=='located'||!c.location_review_source||!/(GUGiK|ręczna weryfikacja użytkownika)/u.test(c.location_review_source)||!c.work_location?.trim()||typeof c.latitude!=='number'||typeof c.longitude!=='number'||typeof c.location_accuracy_km!=='number'||![c.latitude,c.longitude,c.location_accuracy_km].every(Number.isFinite)||c.latitude<49||c.latitude>55||c.longitude<14||c.longitude>25||c.location_accuracy_km<0||c.location_accuracy_km>50)return null;
 const d=distanceKm(center.center_lat,center.center_lon,c.latitude,c.longitude);return d+c.location_accuracy_km<radius?[{label:c.work_location,distance:d}]:null;
}
export type BuyerAlert=BuyerAck&{name:string;title:string;sourceUrl:string;industries:TenderIndustry[];places:{label:string;distance:number}[];basis:'official'|'reviewed'};
export function buyerAlerts(state:BuyerState,evidence:ReturnType<typeof buyerEvidence>,at:string){
 const alerts:BuyerAlert[]=[];const acknowledged=new Set(state.acknowledged.map(a=>JSON.stringify([a.key,a.caseId])));let checked=0;let review=0;
 for(const r of evidence.records){const c=r.case;
  const watches=state.watches.filter(w=>r.groups.some(g=>g.key===w.key)&&time(c.published_at)!>time(w.since)!&&!acknowledged.has(JSON.stringify([w.key,c.id])));
  if(!watches.length)continue;checked++;
  if(!r.strict||time(c.published_at)!>time(at)!||time(r.event.created_at)!>time(at)!||time(c.offer_deadline)===null||time(c.offer_deadline)!<=time(at)!||['archived','rejected','submitted'].includes(c.status)){review++;continue;}
  const codes=verifiedProfileCodes(c.original_cpv_codes,c.source,c.source_revision_published_at);if(!codes?.length){review++;continue;}
  const found=classifyTenderIndustries({title:c.title,cpv:codes});let hit=false;
  for(const w of watches){const p=confirmedLocalSites(c,w.radius),industries=found.filter(i=>w.industries.includes(i)),g=r.groups.find(g=>g.key===w.key)!;if(!p||!industries.length)continue;hit=true;alerts.push({key:w.key,caseId:c.id,eventId:r.event.id,publishedAt:c.published_at!,name:g.name,title:c.title,sourceUrl:c.source_url!,industries,places:p,basis:g.basis});}
  if(!hit)review++;
 }
 const sorted=alerts.sort((a,b)=>time(b.publishedAt)!-time(a.publishedAt)!||a.caseId.localeCompare(b.caseId)||a.key.localeCompare(b.key));return {alerts:sorted.slice(0,BUYER_ALERT_LIMIT),checked,review,partial:evidence.partial||sorted.length>BUYER_ALERT_LIMIT,asOf:at};
}
export function nextBuyerAction(state:BuyerState,groups:BuyerGroup[],raw:unknown,alerts:BuyerAlert[],at:string):Action|null{
 if(!obj(raw)||!validBuyerKey(raw.key)||!stamp(at))return null;const active=state.watches.some(w=>w.key===raw.key),revision=state.revision+1;
 if(raw.action==='follow'&&exact(raw,['action','key','radius','industries'])&&!active&&radiusOk(raw.radius)&&industryOk(raw.industries)&&state.watches.length<BUYER_WATCH_LIMIT&&revision+state.watches.length+1<=BUYER_EVENT_LIMIT){const group=groups.find(g=>g.key===raw.key);if(group)return {revision,action:'follow',key:raw.key,name:group.name,radius:raw.radius,industries:raw.industries,at};}
 if(raw.action==='unfollow'&&exact(raw,['action','key'])&&active&&revision<=BUYER_EVENT_LIMIT)return {revision,action:'unfollow',key:raw.key,at};
 if(raw.action==='ack'&&exact(raw,['action','key','caseId','eventId','publishedAt'])&&active&&revision+state.watches.length<=BUYER_EVENT_LIMIT&&!state.acknowledged.some(a=>a.key===raw.key&&a.caseId===raw.caseId)){const a=alerts.find(a=>a.key===raw.key&&a.caseId===raw.caseId&&a.eventId===raw.eventId&&a.publishedAt===raw.publishedAt);if(a)return {revision,action:'ack',key:a.key,caseId:a.caseId,eventId:a.eventId,publishedAt:a.publishedAt,at};}
 return null;
}
