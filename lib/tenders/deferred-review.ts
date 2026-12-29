import {officialBzpPlatformLink} from "./bzp-platform-procedure";
import {readNoticeFormalEvidence} from "./notice-formal";
import {readNoticePlanReference} from "./notice-plan-references";
/** A deferred discovery is not a located tender. Only actual official worksite
 * evidence with a nearby registry candidate may enter this bounded queue. */
import type {TenderFeedNotice} from "./scanner";
import {distanceKm} from "./policy";
import {lookupRegistry,administrativeAreaMayOverlap,type PlaceQualifiers} from "./prng-registry";
import {validAddressQuery} from "./geocode";
import {BZP_MUNICIPAL_AREA_SOURCE} from "./bzp-worksite-context";
import {uniqueCommuneQualifiers,foldPlace,type RegistryPlace} from "./prng-registry";
import {isWagrowiecCenter,WAGROWIEC_COUNTIES} from "./wagrowiec-source-scope";
import {worksiteRanges} from "./worksite-set";
import type {SearchCenter} from "./scanner";

export const DEFERRED_REPLAY_LIMIT=10;
export const DEFERRED_ADMISSION_LIMIT=80;
export const DEFERRED_CAPACITY=400;
const officialSource=/^(?:miejsce wskazane w ogłoszeniu|tytuł ogłoszenia|opis przedmiotu zamówienia|opisy poszczególnych części BZP)(?: \+ GUGiK.*)?$/u;
export function officialDeferredId(n:Pick<TenderFeedNotice,"source"|"external_id"|"source_url">){
  try{
    const url=new URL(n.source_url);
    if(url.protocol!=="https:"||url.username||url.password||url.port||url.search||url.hash)return false;
    if(n.source==="bzp")return /^\d{4}\/BZP \d{8}\/01$/.test(n.external_id)&&url.hostname==="ezamowienia.gov.pl"&&
      (url.pathname==="/mo-client-board/bzp/notice-details/"+encodeURIComponent(n.external_id)||/^\/mo-client-board\/bzp\/notice-details\/id\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(url.pathname));
    return n.source==="ted"&&/^\d{1,9}-\d{4}$/.test(n.external_id)&&url.hostname==="ted.europa.eu"&&url.pathname==="/pl/notice/-/detail/"+n.external_id;
  }catch{return false;}
}
const nearby=(r:ReturnType<typeof lookupRegistry>["matching"][number],s:SearchCenter)=>r[6]!==null&&r[7]!==null&&distanceKm(s.center_lat,s.center_lon,r[6],r[7])<=s.radius_km+(r[2]==="miasto"?10:5);
// A buyer's regional hint never qualifies an item. Keep exact qualifiers from
// the actual official locality query. Do not ignore a conflicting county.
function parseQuery(value:string):{name:string;q:PlaceQualifiers}|null{
  const [name,...parts]=value.split(",").map(x=>x.trim());
  if(!name||!/^[\p{L}][\p{L} .–-]{1,100}$/u.test(name))return null;
  const q:PlaceQualifiers={};
  for(const p of parts){
    const m=/^(powiat|gmina|woj\.)\s+([\p{L}][\p{L} .–-]{1,100})$/iu.exec(p);if(!m)return null;
    const field=m[1].toLowerCase()==="powiat"?"county":m[1].toLowerCase()==="gmina"?"commune":"province";
    if(q[field])return null;q[field]=m[2];
  }
  return {name,q};
}
/** Areas corroborated by the original BZP title, scope and an administrative
 * identity. Never interpret a free-text area, buyer HQ or city centre as a
 * worksite. A persisted partial set has its own existing evidence rules. */
export function corroboratedBzpArea(n:TenderFeedNotice):{kind:"commune";admin:PlaceQualifiers}|{kind:"city";city:RegistryPlace}|null{
  if(n.source!=="bzp"||n.is_update||!officialDeferredId(n)||n.location_review_status!=="area"||n.latitude!==undefined||n.longitude!==undefined||n.locality_query||n.address_query||n.worksite_set)return null;
  if(n.location_review_source===BZP_MUNICIPAL_AREA_SOURCE){
    const label=/^gmina ([\p{L}][\p{L} .–-]{1,100}), woj\. ([\p{L}][\p{L} .–-]{1,60})$/u.exec(n.work_location??"");
    const admin=label&&uniqueCommuneQualifiers(label[1]);
    return admin&&label&&foldPlace(admin.province!)===foldPlace(label[2])?{kind:"commune",admin}:null;
  }
  // The exact SIMC and canonical area label are emitted only after all
  // original scope sections independently corroborate the named city.
  const simc=/^opis przedmiotu zamówienia \+ GUGiK PRNG, SIMC (\d{7})$/u.exec(n.location_review_source??"");
  const name=/^([\p{L}][\p{L} .–-]{1,100}) – (?:obszar robót|(?:[2-9]|[1-9]\d) części)$/u.exec(n.work_location??"");
  if(!simc||!name)return null;
  const matches=lookupRegistry(name[1],{city:true}).matching;
  return matches.length===1&&matches[0][0]===name[1]&&matches[0][1]===simc[1]?{kind:"city",city:matches[0]}:null;
}
/** An exact named administrative area may overlap the search radius. It does
 * not establish an individual address, distance, or in-radius classification. */
export function plausibleMunicipalWorksite(n:TenderFeedNotice,settings:SearchCenter){
  const area=corroboratedBzpArea(n);if(!area)return false;
  if(area.kind==="commune")return administrativeAreaMayOverlap(area.admin,r=>nearby(r,settings));
  const city=area.city;
  // For a city with county rights around Wągrowiec, use the actual pinned
  // PRG county boundary overlap (not the city representative point). The
  // slight allowed centre variance is a review-only uncertainty, never a pin.
  if(isWagrowiecCenter(settings)&&foldPlace(city[4])===foldPlace(city[0])){
    const county=WAGROWIEC_COUNTIES.find(row=>foldPlace(row[1])===foldPlace(city[0]));
    return Boolean(county&&county[2]<=Math.min(60,settings.radius_km)+distanceKm(52.808,17.199,settings.center_lat,settings.center_lon));
  }
  return nearby(city,settings);
}
export function plausibleDeferredWorksite(n:TenderFeedNotice,settings:SearchCenter){
  if(plausibleMunicipalWorksite(n,settings))return true;
  if(n.is_update||!officialDeferredId(n)||!officialSource.test(n.location_review_source??""))return false;
  if(validAddressQuery(n.address_query)&&lookupRegistry(n.address_query.city).all.some(r=>n.address_query!.simcs.includes(r[1])&&nearby(r,settings)))return true;
  if(worksiteRanges(n.worksite_set,settings).worksite_point_ranges.some(p=>p.range==="inside"||p.range==="borderline"))return true;
  const query=n.locality_query&&parseQuery(n.locality_query);
  if(query){
    const registry=lookupRegistry(query.name,query.q);
    if(registry.matching.some(r=>nearby(r,settings)))return true;
    if(registry.outsideCollision&&!registry.matching.length&&administrativeAreaMayOverlap(query.q,r=>nearby(r,settings)))return true;
  }
  // Multiple unresolved explicit names can contain a near homonym. Never
  // match a free-text area/title or replace administrative qualifications.
  if(n.worksite_set?.completeness==="partial")for(const name of n.worksite_set.unresolved){
    const q=parseQuery(name.replace(/, pow\. /g,", powiat ").replace(/, gm\. /g,", gmina "));
    if(q&&lookupRegistry(q.name,q.q).matching.some(r=>nearby(r,settings)))return true;
  }
  return false;
}
export type DeferredEntry={source:string;external_id:string;offer_deadline:string;notice:TenderFeedNotice;revision_published_at:string|null;revision_id:string|null};
export type DeferredClaim=DeferredEntry & {attempts:number};
export type DeferredKnown=Pick<DeferredEntry,"source"|"external_id"|"offer_deadline"|"revision_published_at"|"revision_id">&{revision_conflict:boolean};
export function deferredSnapshot(n:TenderFeedNotice,due:string|null,now:Date,settings:SearchCenter,revision?:{published:number;revision:string}):DeferredEntry|null{
  if(!due||!Number.isFinite(Date.parse(due))||Date.parse(due)<=now.valueOf()||!plausibleDeferredWorksite(n,settings))return null;
  // Store whitelisted bounded public fields only, never raw notice body,
  // buyer contact data, internal IDs, or a guessed latitude/longitude.
  const formal=n.source==="bzp"&&!revision?readNoticeFormalEvidence(n.official_formal_evidence):null;
  const plan=n.source==="bzp"?readNoticePlanReference(n.official_plan_reference):null;
  const snapshot:TenderFeedNotice={source:n.source,external_id:n.external_id,source_url:n.source_url,reference:n.reference.slice(0,200),title:n.title.slice(0,350),buyer:n.buyer.slice(0,250),published_at:n.published_at,offer_deadline:due,...(n.historical_offer_deadline&&{historical_offer_deadline:n.historical_offer_deadline}),
    cpv:n.cpv?.slice(0,40),procedure_url:n.procedure_url,...(!revision&&officialBzpPlatformLink(n)&&{official_platform_procedure_url:officialBzpPlatformLink(n)}),work_location:n.work_location?.slice(0,250),locality_query:n.locality_query?.slice(0,220),address_query:validAddressQuery(n.address_query)?n.address_query:undefined,worksite_set:n.worksite_set,
    location_review_status:n.location_review_status,location_review_source:n.location_review_source?.slice(0,350),location_review_reason:n.location_review_reason?.slice(0,600),location_review_candidates:n.location_review_candidates,official_value_pln:n.official_value_pln,official_bzp_value_field:n.official_bzp_value_field,...(formal&&{official_formal_evidence:formal}),...(plan&&{official_plan_reference:plan})};
  return {source:n.source,external_id:n.external_id,offer_deadline:due,notice:snapshot,revision_published_at:revision?new Date(revision.published).toISOString():null,revision_id:revision?.revision??null};
}
export function deferredKey(n:Pick<TenderFeedNotice,"source"|"external_id">){return n.source+":"+n.external_id;}
export type DeferredAmendment={source:string;external_id:string;prior_external_id:string|null;reference:string|null;published_at:string;offer_deadline:string|null;previous_deadline:string|null;deadline_invalid:boolean;revision_id:string};
export function deferredAmendments(notices:readonly TenderFeedNotice[]):DeferredAmendment[]{
  const out:DeferredAmendment[]=[];
  for(const n of notices){
    if(!n.is_update||!n.published_at||!Number.isFinite(Date.parse(n.published_at)))continue;
    const invalid=n.source==="bzp"&&n.deadline_evidence_invalid===true;
    const due=n.offer_deadline&&Number.isFinite(Date.parse(n.offer_deadline))?new Date(n.offer_deadline).toISOString():null;
    if(!due&&!invalid)continue;
    const previous=n.previous_offer_deadline&&Number.isFinite(Date.parse(n.previous_offer_deadline))?new Date(n.previous_offer_deadline).toISOString():null;
    // A real source URL and formal revision ID, not arbitrary title matching.
    const normalized=n.source==="bzp"?{...n,external_id:n.external_id.replace(/\/\d{2}$/,"/01"),source_url:n.source_url.replace(/%2F\d{2}$/i,"%2F01")}:n;
    if(!officialDeferredId(normalized)||n.source==="bzp"&&!/^\d{4}\/BZP \d{8}\/\d{2}$/.test(n.external_id))continue;
    const validRef=n.source==="bzp"?/^(?:ocds-148610-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|\d{4}\/BZP \d{8})$/i:/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    const validPrior=n.source==="bzp"?/^\d{4}\/BZP \d{8}\/\d{2}$/:/^\d{1,9}-\d{4}$/;
    const prior=n.prior_external_id&&validPrior.test(n.prior_external_id)?n.prior_external_id:null;
    const reference=validRef.test(n.reference)?n.reference:null;
    if(!prior&&!reference)continue;
    out.push({source:n.source,external_id:n.external_id,prior_external_id:prior,reference,published_at:new Date(n.published_at).toISOString(),offer_deadline:due,previous_deadline:previous,deadline_invalid:invalid,revision_id:n.external_id});
  }
  // Existing feeds are bounded; prefer latest updates if a malformed provider
  // ever exceeds our hard JSON/RPC limit.
  return out.sort((a,b)=>Date.parse(b.published_at)-Date.parse(a.published_at)).slice(0,1200);
}
