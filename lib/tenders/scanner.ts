import {bzpPlatformProcedure} from "./bzp-platform-procedure";
/**
 * Official read-only procurement feeds. No marketplace crawling or buyer-city
 * geocoding. Provider docs:
 * https://ezamowienia.gov.pl/pl/integracja/
 * https://docs.ted.europa.eu/api/latest/search.html
 */
import { enrichLocalities } from "./geocode";
import { distanceKm } from "./policy";
import type {LocalSourceScope} from "./wagrowiec-source-scope";
import { tedProcedureEstimate } from "./ted-value";
import { bzpProcedureEstimateEvidence,type BzpEstimateField } from "./bzp-value";
import {extractBzpBuyerIdentity,extractTedBuyerIdentity,type BuyerIdentity} from "./buyer-identity";
import {visibleBzpHtml} from "./bzp-visible-html";
import {extractBzpFormalEvidence,type NoticeFormalEvidence} from "./notice-formal";
import {extractNoticePlanReference,type NoticePlanReference} from "./notice-plan-references";
import { worksiteRanges,makeWorksiteSet } from "./worksite-set";
import { extractWorksite,combineWorksiteLots,type LocationReviewStatus } from "./worksite";
import { lookupRegistry } from "./prng-registry";
import {parcelHint} from "./worksite-parcel-hint";
import {refineBzpNamedWorksite,incompleteBzpLots,explicitMunicipalParcelLots,explicitMunicipalRoadLots} from "./bzp-worksite-context";
import { isBzpProvince,isRegionalWindow,regionalWindowRange,DEFAULT_REGIONAL_WINDOW,type BzpProvince,type RegionalWindow } from "./bzp-regions";
export type TenderFeedNotice = {
  source: string;
  external_id: string;
  reference: string;
  title: string;
  buyer: string;
  source_url: string;
  procedure_url?: string;
  official_platform_procedure_url?: string;
  work_location?: string;
  latitude?: number;
  longitude?: number;
  location_accuracy_km?: number;
  location_registry?: string;
  locality_query?: string;
  address_query?: import("./worksite-address").AddressQuery;
  worksite_set?: import("./worksite-set").WorksiteSet;
  address_attempted?:boolean;
  locality_attempted?:boolean;
  location_lookup_deferred?:boolean;
  address_resolution?:"matched"|"rejected"|"provider_error"|"not_needed";
  location_review_status?:LocationReviewStatus;
  location_review_reason?:string;
  location_review_source?:string;
  location_review_candidates?:number;
  /** Buyer province may only prioritize review; never confirms worksite. */
  region_hint?: string;
  official_value_pln?:number;
  official_bzp_value_field?:BzpEstimateField;
  official_formal_evidence?:NoticeFormalEvidence;
  official_buyer_identity?:BuyerIdentity;
  official_plan_reference?:NoticePlanReference;
  offer_deadline?: string;
  /** Original body date is historical; the BZP API may already expose a later effective deadline. */
  historical_offer_deadline?: string;
  /** In-memory replay anchor from a previously verified revision. */
  deadline_basis_published_at?: string;
  previous_offer_deadline?: string;
  deadline_evidence_invalid?: boolean;
  published_at?: string;
  cpv?: string[];
  revision_key?: string;
  is_update?: boolean;
  prior_external_id?: string;
};
type FeedStatus = { source: string; status: "ok" | "partial" | "error"; message?: string; count?: number };
type FeedResult = { notices: TenderFeedNotice[]; sources: FeedStatus[]; geocoding?: Awaited<ReturnType<typeof enrichLocalities>> };
type FeedOptions = { localScope?:LocalSourceScope; now?: Date; regionalProvince?: BzpProvince; regionalWindow?:RegionalWindow; sources?: string[]; fetchImpl?: typeof fetch; geocodeFetchImpl?: typeof fetch; geocodeRelevant?: (notice:TenderFeedNotice)=>boolean; geocodePriority?: (notice:TenderFeedNotice)=>number; deferAddresses?:boolean };
type JsonRecord = Record<string, unknown>;
type BzpType = "ContractNotice" | "NoticeUpdateNotice";
const BZP = "https://ezamowienia.gov.pl/mo-board/api/v1/notice";
const TED = "https://api.ted.europa.eu/v3/notices/search";
const USER_AGENT = "TenderLoop/1.0 (Project Octopus; procurement notices)";
const REQUEST_MS = 9500;
const RETRY_BUDGET = 2; // at most 26 ordinary BZP requests + 2 retries (< 30/min)
const RETRY_DELAY_MS = 180;
const BZP_STREAM_MS = 17000;
const FEED_MS = 45000;
const WINDOW_HOURS = 36;
const PAGE_SIZE = 100;
// TED Search documents 250 notices/page and 10,000 selected fields/page.
// 21 fields × 250 = 5,250; BZP limits are independent.
const TED_PAGE_SIZE = 250;
const TED_RETRY_AFTER_MAX_MS = 10000;
const MAX_PAGES = 10;
const BZP_STREAMS = [
  { type: "ContractNotice", order: "Works", pages: 8 },
  { type: "ContractNotice", order: "Services", pages: 8 },
  { type: "NoticeUpdateNotice", order: undefined, pages: 10 },
] as const;
// Separate regional runs are capped at 14 requests plus 2 transient retries;
// do not extend the nationwide daily source window or provider rate budget.
const BZP_REGIONAL_STREAMS = [
  {type:"ContractNotice",order:"Works",pages:4},
  {type:"ContractNotice",order:"Services",pages:4},
  {type:"NoticeUpdateNotice",order:undefined,pages:6},
] as const;
const BZP_NUMBER = /^\d{4}\/BZP \d{8}\/\d{2}$/;
const OCID = /^ocds-148610-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const HEAD = { Accept: "application/json", "User-Agent": USER_AGENT };
const WARSAW_OFFSET = new Intl.DateTimeFormat("en", { timeZone: "Europe/Warsaw", timeZoneName: "longOffset" });

const record = (value: unknown): JsonRecord | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : undefined;
const str = (v: unknown): string => typeof v === "string" ? v.trim() : "";
const arr = (v: unknown): string[] => Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : [];
const uniq = (v: string[]) => Array.from(new Set(v));
const cpvCodes = (...values: unknown[]): string[] =>
  uniq(values.flatMap(arr).flatMap((value) => value.match(/(?<!\d)\d{8}(?:-\d)?(?!\d)/g) ?? []));
export const safeISO = (value: unknown) => {
  const date = str(value);
  // Never interpret zone-less values in the server's local time zone.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(date)) return undefined;
  // Date.parse silently normalizes e.g. 30 February and 24:00. An invalid
  // civil date is not evidence of a submission deadline or publication.
  const civil=date.slice(0,19),civilMs=Date.parse(civil+"Z");
  if(!Number.isFinite(civilMs)||new Date(civilMs).toISOString().slice(0,19)!==civil)return undefined;
  const ms = Date.parse(date);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};

// A buyer province may prioritize additional review only. Never resolves location.
export type SearchCenter={center_lat:number;center_lon:number;radius_km:number};
export function localityPriority(notice:TenderFeedNotice,centers:readonly SearchCenter[]):number {
  if(typeof notice.latitude==="number"&&typeof notice.longitude==="number"&&typeof notice.location_accuracy_km==="number"){
    return centers.some(c=>distanceKm(c.center_lat,c.center_lon,notice.latitude!,notice.longitude!)-notice.location_accuracy_km!<=c.radius_km)?100:0;
  }
  if(notice.worksite_set&&centers.some(c=>worksiteRanges(notice.worksite_set,c).worksite_point_ranges.some(p=>p.range==="inside"||p.range==="borderline")))return 100;
  const names=notice.locality_query?[notice.locality_query.split(",")[0]]:(notice.work_location??"").split(",").map(x=>x.trim());
  const candidates=names.flatMap(name=>lookupRegistry(name).all);
  if(candidates.some(row=>row[6]!==null&&row[7]!==null&&centers.some(c=>distanceKm(c.center_lat,c.center_lon,row[6]!,row[7]!)<=Number(c.radius_km)+20)))return 100;
  if(centers.some(c=>distanceKm(c.center_lat,c.center_lon,52.808,17.199)<=Number(c.radius_km)+110)&&["PL30","PL04"].includes(notice.region_hint??"")&&notice.locality_query)return 55;
  return notice.locality_query?10:0;
}

/** For textual BZP fields contained in the documented feed payload only. */
export function noticeText(value: unknown, preserveBlocks=false): string {
  const html=visibleBzpHtml(value);
  return (preserveBlocks?html.replace(/<\/?(?:p|div|br|h[1-6]|li|tr|section)\b[^>]{0,1000}>/giu,"\n"):html)
    .replace(/<[^<>]{0,1000}>/g, " ")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (_all, encoded: string) => {
      const code = /^x/i.test(encoded) ? parseInt(encoded.slice(1), 16) : Number(encoded);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(preserveBlocks?/[^\S\r\n]+/gu:/\s+/gu, " ");
}

export function warsawTime(day: string, time: string) {
  const civil = `${day}T${time.length === 5 ? time + ":00" : time}`;
  const utc = safeISO(civil + "Z");
  if (!utc || utc.slice(0, 19) !== civil) return undefined;
  // A local time may be nonexistent or ambiguous at a clock change.
  const possible = ["+01:00", "+02:00"].flatMap((offset) => {
    const instant = safeISO(civil + offset);
    const zone = instant && WARSAW_OFFSET.formatToParts(new Date(instant)).find((p) => p.type === "timeZoneName")?.value;
    return zone === "GMT" + offset && instant ? [instant] : [];
  });
  return possible.length === 1 ? possible[0] : undefined;
}

export function extractBzpWorksite(title:string,htmlBody:unknown,storedLocation?:string|null,buyer?:{name:string;city:string;province?:string}){
  const text=noticeText(htmlBody);
  // Only explicit worksite labels and procurement-scope sections (including
  // repeated description sections for lots). Organization address and contact
  // fields are never inputs to worksite extraction.
  const scopeSections=[...text.matchAll(/(?:4\.2\.2\.\)?\s*)?Krótki opis przedmiotu zamówienia:?\s*([\s\S]{1,14000}?)(?=4\.2\.[3-9]\.|4\.3\.|SEKCJA V|$)/gi)].map(m=>m[1]);
  const description=scopeSections.join("; ");
  const explicit=[...text.matchAll(/(?:miejsce realizacji zamówienia|miejsce wykonania zamówienia|miejsce świadczenia usług|lokalizacja inwestycji|adres inwestycji)\s*:\s*([^;]{2,250}?)(?=\s+\d(?:\.\d){0,2}\.\)?\s|(?<!\b(?:ul|al|pl|os|dz|gm|m|woj|pow|nr|św|dr|prof|gen|im|ks|np|ewid))\.(?=\s*[A-ZĄĆĘŁŃÓŚŹŻ]|$)|;|$)/giu)].map(m=>m[1].trim()).filter(Boolean);
  let base=extractWorksite({title,officialPlaces:explicit,scope:description,storedLocation});
  // When the title admits multiple registry localities, a single, explicit
  // cadastral scope can disambiguate it. Require the candidate to be the same
  // registry identity as one of the title aliases, never replace a different
  // worksite, explicit performance field, area or multi-site result.
  if(!explicit.length&&scopeSections.length===1&&base.location_review_status==="ambiguous"&&base.work_location){
    const hint=parcelHint(title,text);
    if(hint){const hit=lookupRegistry(hint.region,{commune:hint.commune}),prior=lookupRegistry(base.work_location).all;
      if(hit.matching.length===1&&!hit.outsideCollision&&prior.some(r=>r[1]===hit.matching[0][1])){
        const refined=extractWorksite({title,officialPlaces:[hint.region+", gmina "+hint.commune],scope:description,storedLocation});
        if(refined.location_review_status==="located")base={...refined,location_review_source:"Jednoznaczny opis działki i gminy w ogłoszeniu BZP + "+refined.location_registry};
      }
    }
  }
  if(buyer&&!explicit.length&&!base.worksite_set&&["ambiguous","pending","missing"].includes(base.location_review_status)&&scopeSections.length){
    // Official HTML uses separate paragraphs for labelled worksites. The
    // flattened legacy scope still supports existing title/municipal evidence.
    const structured=[...noticeText(htmlBody,true).replace(/\r?\n(?:[ \t]*\r?\n)+/gu,"\n").matchAll(/(?:4\.2\.2\.\)?\s*)?Krótki opis przedmiotu zamówienia:?\s*([\s\S]{1,14000}?)(?=4\.2\.[3-9]\.|4\.3\.|SEKCJA V|$)/gi)].map(m=>m[1]);
    base=refineBzpNamedWorksite(title,scopeSections,explicit,base,buyer,structured.length===scopeSections.length?structured:scopeSections);
  }
  if(scopeSections.length>1&&!explicit.length){
    const lotCount=[...text.matchAll(/4\.1\.9\.\)?\s*Liczba części:\s*(\d{1,2})(?=\s|$)/giu)];
    if(lotCount.length===1){
      const structured=[...noticeText(htmlBody,true).replace(/\r?\n(?:[ \t]*\r?\n)+/gu,"\n").matchAll(/(?:4\.2\.2\.\)?\s*)?Krótki opis przedmiotu zamówienia:?\s*([\s\S]{1,14000}?)(?=4\.2\.[3-9]\.|4\.3\.|SEKCJA V|$)/gi)].map(m=>m[1]);
      if(structured.length===scopeSections.length){
        if(buyer){const roads=explicitMunicipalRoadLots(title,structured,Number(lotCount[0][1]),buyer);if(roads)return roads;}
        if(base.location_review_status==="area"){const discrete=explicitMunicipalParcelLots(title,structured,Number(lotCount[0][1]));if(discrete)return discrete;}
      }
    }
  }
  if(scopeSections.length>1){
    const lots=scopeSections.map(scope=>extractWorksite({title:"",scope}));
    const multi=combineWorksiteLots(lots)??incompleteBzpLots(lots);
    if(multi){
      if(base.location_review_status==="area"){const set=multi.worksite_set;return {...base,...(set&&{worksite_set:makeWorksiteSet(set.points,[...set.unresolved,"Geometria obszaru lub odcinka niezweryfikowana"],false)??undefined})};}
      return multi;
    }
  }
  return base;
}

export function bzpRecord(raw: JsonRecord, kind: BzpType): TenderFeedNotice | null | undefined {
  const external_id = str(raw.noticeNumber);
  const title = str(raw.orderObject);
  const tenderId = str(raw.tenderId);
  const published_at = safeISO(raw.publicationDate);
  if (!BZP_NUMBER.test(external_id) || !title || !published_at || str(raw.noticeType) !== kind) return undefined;
  const cpv = cpvCodes(raw.cpvCode);
  const is_update = kind === "NoticeUpdateNotice" || !external_id.endsWith("/01");
  const officialValue=is_update?null:bzpProcedureEstimateEvidence(raw);
  const text = noticeText(raw.htmlBody);
  const originalText=is_update?null:text;
  const platformProcedure=originalText?bzpPlatformProcedure(originalText):null;
  const formal=originalText?extractBzpFormalEvidence(originalText):null;
  const buyerIdentity=originalText?extractBzpBuyerIdentity(originalText,str(raw.organizationName)):null;
  const plan=originalText?extractNoticePlanReference(originalText):null;
  const prior = /Numer zmienianego ogłoszenia w BZP:\s*(\d{4}\/BZP \d{8})(?:\/(\d{2}))?(?:\s*3\.3\.\)\s*Identyfikator ostatniej wersji zmienianego ogłoszenia:\s*(\d{2}))?/i.exec(text);
  // Keep explicitly linked revisions even with no CPV, so a change can
  // match an earlier technical tender already captured by the workspace.
  // Scope matching belongs to the individual workspace, not a shared feed.
  // Prefer an explicitly labelled performance field even when unknown.
  const geo=extractBzpWorksite(title,raw.htmlBody,undefined,{name:str(raw.organizationName),city:str(raw.organizationCity),province:str(raw.organizationProvince)});
  const reference = OCID.test(tenderId) ? tenderId : (prior?.[1] ?? external_id.slice(0, -3));
  const pairs=[...text.matchAll(/Termin składania ofert\s+Przed zmianą:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)\s+Po zmianie:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)(?=\s|$)/gi)];
  const historical=[...text.matchAll(/8\.1\.\)?\s*Termin składania ofert:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)(?=\s|$)/gi)];
  const apiDue=safeISO(raw.submittingOffersDate);
  const oldDue=pairs.length===1?warsawTime(pairs[0][1],pairs[0][2]):undefined;
  const newDue=pairs.length===1?warsawTime(pairs[0][3],pairs[0][4]):undefined;
  const originalDue=historical.length===1?warsawTime(historical[0][1],historical[0][2]):undefined;
  const hasChangeField=/Termin składania ofert\s+Przed zmianą/i.test(text);
  // A malformed or incomplete change must not silently fall back to a
  // mutable API field. API-only revision dates have no before-value proof.
  const invalid=is_update&&(hasChangeField&&(!oldDue||!newDue||pairs.length!==1)||!hasChangeField&&Boolean(apiDue));
  const prior_external_id = prior && (prior[2] || prior[3])
    ? `${prior[1]}/${prior[2] || prior[3]}`
    : is_update && kind === "ContractNotice" ? `${external_id.slice(0, -2)}${String(Number(external_id.slice(-2)) - 1).padStart(2, "0")}` : undefined;
  return {
    source: "bzp",
    external_id,
    ...(officialValue!==null&&{official_value_pln:officialValue.amount,official_bzp_value_field:officialValue.field}),
    ...(formal&&{official_formal_evidence:formal}),
    ...(buyerIdentity&&{official_buyer_identity:buyerIdentity}),
    ...(plan&&{official_plan_reference:plan}),
    reference,
    title,
    buyer: str(raw.organizationName),
    source_url: UUID.test(str(raw.objectId)) ? `https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/${str(raw.objectId)}` : `https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/${encodeURIComponent(external_id)}`,
    ...(platformProcedure&&{official_platform_procedure_url:platformProcedure}),
    ...(OCID.test(tenderId) && { procedure_url: `https://ezamowienia.gov.pl/mp-client/search/list/${tenderId}` }),
    ...(prior_external_id && { prior_external_id }),
    ...(is_update && { is_update, revision_key: external_id }),
    published_at,
    offer_deadline: is_update?(invalid?undefined:newDue):apiDue,
    ...(!is_update&&originalDue&&{historical_offer_deadline:originalDue}),
    ...(is_update&&!invalid&&oldDue&&{previous_offer_deadline:oldDue}),
    ...(invalid&&{deadline_evidence_invalid:true}),
    cpv,
    ...(/^(?:PL)?\d{2}$/.test(str(raw.organizationProvince))&&{region_hint:str(raw.organizationProvince).replace(/^([0-9]{2})$/,"PL$1")}),
    ...geo,
  };
}

function localized(value: unknown): string {
  const dict = record(value);
  if (!dict) return arr(value)[0] ?? "";
  return arr(dict.pol)[0] ?? arr(dict.eng)[0] ?? Object.values(dict).flatMap(arr)[0] ?? "";
}
const TED_FIELDS = [
  "publication-number", "title-proc", "buyer-name", "buyer-identifier", "publication-date", "form-type",
  "procedure-identifier", "change-notice-version-identifier", "main-classification-proc",
  "additional-classification-proc", "main-classification-lot", "place-of-performance-city-proc",
  "place-of-performance-city-lot", "place-of-performance-subdiv-proc", "place-of-performance-subdiv-lot", "description-proc", "description-lot", "deadline-receipt-tender-date-lot", "deadline-receipt-tender-time-lot",
  "estimated-value-proc", "estimated-value-cur-proc",
];
const TZ_DATE = /^(\d{4}-\d{2}-\d{2})(?:[+-]\d{2}:\d{2}|Z)?$/;
const TED_NUMBER = /^\d{1,9}-\d{4}$/;
function canonicalTedNumber(value:string){return TED_NUMBER.test(value)&&!/^0+-/.test(value)?value.replace(/^0+(?=\d)/,""):"";}
function tedRecord(raw: JsonRecord): TenderFeedNotice | null | undefined {
  const external_id = canonicalTedNumber(str(raw["publication-number"]));
  const title = localized(raw["title-proc"]);
  const pub = TZ_DATE.exec(str(raw["publication-date"]));
  const procedure = str(raw["procedure-identifier"]);
  const rawPrior = str(raw["change-notice-version-identifier"]);
  const prior = canonicalTedNumber(rawPrior);
  if (!TED_NUMBER.test(external_id) || !title || !pub) return undefined;
  const published_at=warsawTime(pub[1], "00:00");
  if(!published_at)return undefined;
  const is_update = Boolean(rawPrior) || str(raw["form-type"]) === "change";
  const officialValue=is_update?null:tedProcedureEstimate(raw);
  const buyerIdentity=!is_update&&str(raw["form-type"])==="competition"?extractTedBuyerIdentity(raw,localized(raw["buyer-name"])):null;
  const cpv = cpvCodes(raw["main-classification-proc"], raw["additional-classification-proc"], raw["main-classification-lot"]);
  // Scope matching belongs to the individual workspace, not a shared feed.
  const cityProc=arr(raw["place-of-performance-city-proc"]),cityLots=arr(raw["place-of-performance-city-lot"]),subdivLots=arr(raw["place-of-performance-subdiv-lot"]);
  const geo = extractWorksite({title,officialPlaces:uniq([...cityProc,...cityLots]),officialPlacesComplete:Math.max(cityLots.length,subdivLots.length)<=1||cityLots.length>=subdivLots.length,
    worksiteNuts:uniq([...arr(raw["place-of-performance-subdiv-proc"]),...arr(raw["place-of-performance-subdiv-lot"])]),
    scope:[localized(raw["description-proc"]),localized(raw["description-lot"])].filter(Boolean).join("; ")});
  const dates = uniq(arr(raw["deadline-receipt-tender-date-lot"]));
  const times = uniq(arr(raw["deadline-receipt-tender-time-lot"]));
  // Do not collapse different lot deadlines to one possibly incorrect date.
  const day = dates.length === 1 && TZ_DATE.exec(dates[0]);
  const time = times.length === 1 ? times[0] : "";
  const offer_deadline = day && /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:[+-]\d{2}:\d{2}|Z)$/.test(time)
    ? safeISO(`${day[1]}T${time}`) : undefined;
  return {
    source: "ted",
    external_id,
    ...(officialValue!==null&&{official_value_pln:officialValue}),
    ...(buyerIdentity&&{official_buyer_identity:buyerIdentity}),
    reference: UUID.test(procedure) ? procedure : (TED_NUMBER.test(prior) ? prior : external_id),
    title,
    buyer: localized(raw["buyer-name"]),
    source_url: `https://ted.europa.eu/pl/notice/-/detail/${external_id}`,
    published_at,
    offer_deadline,
    cpv,
    ...(is_update && { is_update, revision_key: external_id }),
    ...(TED_NUMBER.test(prior) && { prior_external_id: prior }),
    ...geo,
  };
}

export function tedRetryAfterMs(value:string|null,now=Date.now()):number|null{
  if(!value)return null;
  const raw=value.trim();
  if(/^\d+$/.test(raw)){const seconds=Number(raw);return Number.isSafeInteger(seconds)&&seconds<=Number.MAX_SAFE_INTEGER/1000?seconds*1000:null;}
  if(!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(raw))return null;
  const time=Date.parse(raw);return Number.isFinite(time)?Math.max(0,time-now):null;
}
class HttpError extends Error {
  readonly status:number;
  readonly retryAfterMs:number|null;
  constructor(status:number,retryAfterMs:number|null=null){super(`HTTP ${status}`);this.status=status;this.retryAfterMs=retryAfterMs;}
}
type RetryBudget = { remaining: number; tedRateRemaining?:number };
async function retryDelay(stop: AbortSignal,ms=RETRY_DELAY_MS) {
  stop.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(stop.reason); };
    const timer = setTimeout(() => { stop.removeEventListener("abort", onAbort); resolve(); }, ms);
    stop.addEventListener("abort", onAbort, { once: true });
  });
}
async function publicJson(url: string | URL, init: RequestInit, fetchImpl: typeof fetch, stop: AbortSignal, budget: RetryBudget, tedDeadline?:number) {
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.any([stop, AbortSignal.timeout(REQUEST_MS)]);
    try {
      timeout.throwIfAborted();
      const response = await fetchImpl(url, { ...init, signal: timeout, redirect: "error", cache: "no-store" });
      if (!response.ok) {
        try { await response.body?.cancel(); } catch { /* keep the original status */ }
        throw new HttpError(response.status,tedDeadline!==undefined&&response.status===429?tedRetryAfterMs(response.headers.get("retry-after")):null);
      }
      const value: unknown = await response.json();
      timeout.throwIfAborted();
      return value;
    } catch (e) {
      // Only TED: one provider-directed 429 retry across this whole stream.
      // No header, long cooldown, or insufficient remaining run budget: stop.
      if(e instanceof HttpError&&e.status===429&&tedDeadline!==undefined){
        const wait=e.retryAfterMs===null?null:Math.max(1000,e.retryAfterMs);
        if(wait===null||wait>TED_RETRY_AFTER_MAX_MS||Date.now()+wait+REQUEST_MS>tedDeadline||stop.aborted||attempt>=1||budget.remaining<1||(budget.tedRateRemaining??0)<1){
          throw new Error("HTTP 429: limit TED; brak bezpiecznego ponowienia w tym przebiegu (pozostała część nieodczytana)");
        }
        budget.remaining--;budget.tedRateRemaining=(budget.tedRateRemaining??0)-1;
        await retryDelay(stop,wait);continue;
      }
      const temporary = e instanceof HttpError
        ? [408, 500, 502, 503, 504].includes(e.status)
        : timeout.aborted || e instanceof TypeError;
      if (!temporary || stop.aborted || attempt >= 1 || budget.remaining < 1) throw e;
      budget.remaining--;
      await retryDelay(stop);
    }
  }
}
type Collector = { notices: TenderFeedNotice[]; failures: string[]; pages: number };
const collect = (): Collector => ({ notices: [], failures: [], pages: 0 });
const detail = (e: unknown) => e instanceof Error ? e.message : "błąd pobierania";
function addMapped(state: Collector, raw: unknown[], map: (r: JsonRecord) => TenderFeedNotice | null | undefined) {
  let malformed = 0;
  for (const rawRow of raw) {
    const row = record(rawRow);
    const mapped = row ? map(row) : undefined;
    if (mapped === undefined) malformed++;
    if (mapped) state.notices.push(mapped);
  }
  if (malformed && !state.failures.includes("niepełne lub niepoprawne rekordy")) state.failures.push("niepełne lub niepoprawne rekordy");
}

async function readBzp(from: Date, now: Date, fetchImpl: typeof fetch, province?:BzpProvince, localScope?:LocalSourceScope) {
  const state = collect();
  const stop = AbortSignal.timeout(FEED_MS);
  const budget = { remaining: RETRY_BUDGET };
  const localStreams=[{type:"ContractNotice",order:"Works",pages:2},{type:"ContractNotice",order:"Services",pages:2},{type:"NoticeUpdateNotice",order:undefined,pages:4}] as const;
  const scopes=province?[province]:localScope?localScope.provinces:[undefined];
  scan: for (const area of scopes) for (const { type, order, pages } of (province?BZP_REGIONAL_STREAMS:localScope?localStreams:BZP_STREAMS)) {
    const streamStop = AbortSignal.any([stop, AbortSignal.timeout(BZP_STREAM_MS)]);
    try {
      const cursors = new Set<string>();
      let cursor = "";
      for (let page = 1; page <= pages; page++) {
        const url = new URL(BZP);
        url.search = new URLSearchParams({
          NoticeType: type,
          ...(order && { OrderType: order }),
          ...(area && { OrganizationProvince:area }),
          PublicationDateFrom: from.toISOString(),
          PublicationDateTo: now.toISOString(),
          PageSize: String(PAGE_SIZE),
          ...(cursor && { SearchAfter: cursor }),
        }).toString();
        const value = await publicJson(url, { headers: HEAD }, fetchImpl, streamStop, budget);
        if (!Array.isArray(value)) throw new Error("nieoczekiwany format odpowiedzi");
        state.pages++;
        addMapped(state, value, (row) => bzpRecord(row, type));
        if (value.length < PAGE_SIZE) break;
        cursor = str(record(value.at(-1))?.objectId);
        if (!cursor || cursors.has(cursor)) throw new Error("brak kolejnego kursora");
        cursors.add(cursor);
        if (page === pages) throw new Error("osiągnięto limit stron");
      }
    } catch (e) {
      state.failures.push(`${area?area+"/":""}${type}${order ? "/" + order : ""}: ${detail(e)}`);
      if (stop.aborted || /HTTP (403|429)/.test(detail(e))) break scan;
    }
  }
  return state;
}

const tedDay = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(date).replaceAll("-", "");
async function readTed(from: Date, now: Date, fetchImpl: typeof fetch, localScope?:LocalSourceScope) {
  const state = collect();
  const stop = AbortSignal.timeout(FEED_MS);
  const seenIds = new Set<string>();
  const deadline=Date.now()+FEED_MS;
  const budget = { remaining: RETRY_BUDGET,tedRateRemaining:1 };
  let total:number|undefined;
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = `(publication-date >= ${tedDay(from)} AND publication-date <= ${tedDay(now)}) AND (place-of-performance IN (${localScope?localScope.nuts.join(", "):"POL"})) AND (form-type IN (competition, change))`;
      const value = record(await publicJson(TED, {
        method: "POST",
        headers: { ...HEAD, "Content-Type": "application/json" },
        body: JSON.stringify({ query, fields: TED_FIELDS, page, limit: TED_PAGE_SIZE, scope: "ALL", paginationMode: "PAGE_NUMBER" }),
      }, fetchImpl, stop, budget,deadline));
      if (!Array.isArray(value?.notices) || typeof value.totalNoticeCount !== "number" ||
          !Number.isSafeInteger(value.totalNoticeCount) || value.totalNoticeCount < 0 ||
          typeof value.timedOut !== "boolean") throw new Error("nieoczekiwany format odpowiedzi");
      if(total!==undefined&&total!==value.totalNoticeCount)throw new Error("zmieniła się liczba wyników TED pomiędzy stronami");
      total=value.totalNoticeCount;
      const ids=value.notices.map(row=>canonicalTedNumber(str(record(row)?.["publication-number"]))).filter(Boolean);
      if(new Set(ids).size!==ids.length||ids.some(id=>seenIds.has(id)))throw new Error("powtórzone ogłoszenia TED pomiędzy wynikami");
      ids.forEach(id=>seenIds.add(id));
      state.pages++;
      addMapped(state, value.notices, tedRecord);
      if (value.timedOut) throw new Error("TED nie ukończył wyszukiwania");
      const expected = Math.min(TED_PAGE_SIZE, Math.max(0, value.totalNoticeCount - (page - 1) * TED_PAGE_SIZE));
      if (value.notices.length !== expected) throw new Error("niepełna lub niespójna strona wyników");
      if (page * TED_PAGE_SIZE >= value.totalNoticeCount) break;
      if (page === MAX_PAGES) throw new Error("osiągnięto limit stron");
    }
  } catch (e) {
    state.failures.push(detail(e));
  }
  return state;
}

export async function fetchTenderFeeds(options: FeedOptions = {}): Promise<FeedResult> {
  const now = options.now ?? new Date();
  const regional=options.regionalProvince;
  if(regional!==undefined&&!isBzpProvince(regional))throw new Error("Nieprawidłowe województwo BZP");
  if(options.regionalWindow!==undefined&&(!regional||!isRegionalWindow(options.regionalWindow)))throw new Error("Nieprawidłowy przedział publikacji BZP");
  const {from,to}=regional?regionalWindowRange(options.regionalWindow??DEFAULT_REGIONAL_WINDOW,now):{from:new Date(now.getTime()-WINDOW_HOURS*3600000),to:now};
  const fetchImpl = options.fetchImpl ?? fetch;
  const requested = regional?["bzp"]:uniq((options.sources ?? ["bzp", "ted"]).map((x) => x.toLowerCase().trim()));
  const reads = await Promise.all(requested.map(async (source): Promise<{ rows: TenderFeedNotice[]; status: FeedStatus }> => {
    if (source !== "bzp" && source !== "ted") return { rows: [], status: { source, status: "error", count: 0, message: "brak obsługi tego źródła" } };
    const state = await (source === "bzp" ? readBzp(from, to, fetchImpl,regional,regional?undefined:options.localScope) : readTed(from, now, fetchImpl,options.localScope));
    const dedupe = new Map<string,TenderFeedNotice>();
    const conflictingValues=new Set<string>(),conflictingFormal=new Set<string>(),conflictingPlan=new Set<string>(),conflictingProcedure=new Set<string>(),conflictingIdentity=new Set<string>();
    // Exact repeated snapshots are normal across an overlapping source slice.
    // Divergent core data with the same official ID is not a newer revision.
    // Never choose whichever copy arrived last for dates, procedure or worksite.
    const core=(n:TenderFeedNotice)=>JSON.stringify([n.reference,n.title,n.buyer,n.source_url,n.procedure_url,n.published_at,n.offer_deadline,n.historical_offer_deadline,n.previous_offer_deadline,n.deadline_evidence_invalid,n.is_update,n.prior_external_id,n.revision_key,n.work_location,n.latitude,n.longitude,n.location_accuracy_km,n.locality_query,n.address_query,n.worksite_set,[...(n.cpv??[])].sort()]);
    for(const row of state.notices){
      const prior=dedupe.get(row.external_id);
      if(prior&&core(prior)!==core(row))conflictingIdentity.add(row.external_id);
      if(prior&&(prior.official_value_pln!==row.official_value_pln||prior.official_bzp_value_field!==row.official_bzp_value_field))conflictingValues.add(row.external_id);
      if(prior&&JSON.stringify(prior.official_formal_evidence??null)!==JSON.stringify(row.official_formal_evidence??null))conflictingFormal.add(row.external_id);
      if(prior&&JSON.stringify(prior.official_plan_reference??null)!==JSON.stringify(row.official_plan_reference??null))conflictingPlan.add(row.external_id);
      if(prior&&prior.official_platform_procedure_url!==row.official_platform_procedure_url)conflictingProcedure.add(row.external_id);
      dedupe.set(row.external_id,row);
    }
    for(const id of conflictingValues){const n=dedupe.get(id);if(n){delete n.official_value_pln;delete n.official_bzp_value_field;}}
    for(const id of conflictingFormal){const n=dedupe.get(id);if(n)delete n.official_formal_evidence;}
    for(const id of conflictingPlan){const n=dedupe.get(id);if(n)delete n.official_plan_reference;}
    for(const id of conflictingProcedure){const n=dedupe.get(id);if(n)delete n.official_platform_procedure_url;}
    for(const id of conflictingIdentity)dedupe.delete(id);
    if(conflictingIdentity.size)state.failures.push(`sprzeczne kopie ogłoszeń (${conflictingIdentity.size}); pominięto niepewne dane`);
    if(conflictingProcedure.size)state.failures.push("sprzeczne adresy platformy; zachowano odnośnik do rejestru BZP");
    if(conflictingValues.size||conflictingFormal.size||conflictingPlan.size)state.failures.push("sprzeczne dane wartości, warunków lub planu; pominięto niepewne pola");
    const rows = [...dedupe.values()];
    return {
      rows,
      status: {
        source,
        count: rows.length,
        status: state.failures.length ? (state.pages ? "partial" : "error") : "ok",
        ...(state.failures.length && { message: state.failures.join("; ") }),
      },
    };
  }));
  const notices=reads.flatMap((result)=>result.rows);
  const geocoding=options.geocodeFetchImpl||!options.fetchImpl?await enrichLocalities(options.geocodeRelevant?notices.filter(options.geocodeRelevant):notices,options.geocodeFetchImpl??fetch,options.deferAddresses?15:20,options.geocodePriority,options.deferAddresses?0:5):undefined;
  return { notices, sources: reads.map((result) => result.status), ...(geocoding&&{geocoding}) };
}
