/**
 * Official read-only procurement feeds. No marketplace crawling or buyer-city
 * geocoding. Provider docs:
 * https://ezamowienia.gov.pl/pl/integracja/
 * https://docs.ted.europa.eu/api/latest/search.html
 */
import { enrichLocalities } from "./geocode";
import { distanceKm } from "./policy";
import { tedProcedureEstimate } from "./ted-value";
import { isBzpProvince,REGIONAL_WINDOW_DAYS,type BzpProvince } from "./bzp-regions";
export type TenderFeedNotice = {
  source: string;
  external_id: string;
  reference: string;
  title: string;
  buyer: string;
  source_url: string;
  procedure_url?: string;
  work_location?: string;
  latitude?: number;
  longitude?: number;
  location_accuracy_km?: number;
  location_registry?: string;
  locality_query?: string;
  /** Buyer province may only prioritize review; never confirms worksite. */
  region_hint?: string;
  official_value_pln?:number;
  offer_deadline?: string;
  published_at?: string;
  cpv?: string[];
  revision_key?: string;
  is_update?: boolean;
  prior_external_id?: string;
};
type FeedStatus = { source: string; status: "ok" | "partial" | "error"; message?: string; count?: number };
type FeedResult = { notices: TenderFeedNotice[]; sources: FeedStatus[]; geocoding?: Awaited<ReturnType<typeof enrichLocalities>> };
type FeedOptions = { now?: Date; regionalProvince?: BzpProvince; sources?: string[]; fetchImpl?: typeof fetch; geocodeFetchImpl?: typeof fetch; geocodeRelevant?: (notice:TenderFeedNotice)=>boolean; geocodePriority?: (notice:TenderFeedNotice)=>number };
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
const TECH_TITLE = /(?:\b(?:budow|przebudow|rozbudow|remon|termomoderniz|rewitaliz|moderniz|robot|wykop|drog|chodnik|fiber|swiatlowod|kanaliz|wodociag|wentylac|klimatyzac|sanitarn|elektrycz|teletechnicz|fotowolta|instalac|przepompown|kotlown|odwodn)|\bciepl[a-z]* technolog)/;
const HEAD = { Accept: "application/json", "User-Agent": USER_AGENT };
const WARSAW_OFFSET = new Intl.DateTimeFormat("en", { timeZone: "Europe/Warsaw", timeZoneName: "longOffset" });

const record = (value: unknown): JsonRecord | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : undefined;
const str = (v: unknown): string => typeof v === "string" ? v.trim() : "";
const arr = (v: unknown): string[] => Array.isArray(v) ? v.map(str).filter(Boolean) : str(v) ? [str(v)] : [];
const uniq = (v: string[]) => Array.from(new Set(v));
const fold = (v: string) => v.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
const cpvCodes = (...values: unknown[]): string[] =>
  uniq(values.flatMap(arr).flatMap((value) => value.match(/(?<!\d)\d{8}(?:-\d)?(?!\d)/g) ?? []));
const safeISO = (value: unknown) => {
  const date = str(value);
  // Never interpret zone-less values in the server's local time zone.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(date)) return undefined;
  const ms = Date.parse(date);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};

// Curated, representative points from the public GIOŚ coordinate table (not
// precise worksite pins): https://www.gov.pl/attachment/45930f40-5fdd-4343-be03-3ace843fb8af
// Mieścisko, Budzyń, Damasławek, Kcynia, Kiszkowo: https://www.ppg.zgora.pl/strefy-fis/wspolrzedne-geograficzne.html
// Use only an independently reported place of performance, not organizationCity.
const PLACES = [
  ["Wągrowiec", 52.803011, 17.204861, ["wagrowiec", "wagrowcu"]],
  ["Chodzież", 52.990431, 16.912011, ["chodziez", "chodziezy"]],
  ["Margonin", 52.975481, 17.112889, ["margonin", "margoninie"]],
  ["Rogoźno", 52.750389, 16.998661, ["rogozno", "rogoznie"]],
  ["Skoki", 52.675211, 17.157489, ["skoki", "skokach"]],
  ["Gołańcz", 52.944711, 17.298319, ["golancz", "golanczy"]],
  ["Mieścisko", 52.75, 17.333333, ["miescisko", "miescisku"]],
  ["Budzyń", 52.9, 16.983333, ["budzyn", "budzyniu"]],
  ["Damasławek", 52.833333, 17.5, ["damaslawek", "damaslawku"]],
  ["Kcynia", 52.983333, 17.483333, ["kcynia", "kcyni"]],
  ["Kiszkowo", 52.583333, 17.266667, ["kiszkowo", "kiszkowie"]],
  ["Oborniki", 52.652469, 16.841869, ["oborniki", "obornikach"]],
  ["Gniezno", 52.541414, 17.588831, ["gniezno", "gnieznie"]],
  ["Kłecko", 52.633500, 17.435789, ["klecko", "klecku"]],
  ["Szamocin", 53.030169, 17.129131, ["szamocin", "szamocinie"]],
  ["Poznań", 52.410000, 16.976611, ["poznan", "poznaniu"]],
  ["Kalisz", 51.751331, 18.133981, ["kalisz", "kaliszu"]],
] as const;
type Place = (typeof PLACES)[number];
// Grammatical inflections are not coordinates. A candidate from this mapping
// only becomes a pin after exact GUGiK UUG/TERYT matching (ambiguous names stay unknown).
const BOUNDED_ALIAS:Record<string,string[]>={
  "Łekno":["lekno","leknie"],"Jabłkowo":["jablkowo","jablkowie"],"Owińska":["owinska","owinskach"],
  "Zielonka":["zielonka","zielonce"],"Potasze":["potasze","potaszach"],"Czerwonak":["czerwonak","czerwonaku"],
  "Koziegłowy":["kozieglowy","kozieglowach"],"Piła":["pila","pile"],"Wysoka":["wysoka","wysokiej"],
  "Nakło nad Notecią":["naklo nad notecia","nakle nad notecia"],"Żnin":["znin","zninie"],"Szubin":["szubin","szubinie"],
  "Łabiszyn":["labiszyn","labiszynie"],"Mrocza":["mrocza","mroczy"],"Janowiec Wielkopolski":["janowiec wielkopolski","janowcu wielkopolskim"],
  "Mogilno":["mogilno","mogilnie"],"Czarnków":["czarnkow","czarnkowie"],"Trzcianka":["trzcianka","trzciance"],
  "Sępólno Krajeńskie":["sepolno krajenskie","sepolnie krajenskim"],"Chojnice":["chojnice","chojnicach"],
  "Swarzędz":["swarzedz","swarzedzu"],"Murowana Goślina":["murowana goslina","murowanej goslinie"],
  "Pruszków":["pruszkow","pruszkowie"],"Wrocław":["wroclaw","wroclawiu"],"Szczecin":["szczecin","szczecinie"],
  "Łódź":["lodz","lodzi"],"Warszawa":["warszawa","warszawie"],"Kraków":["krakow","krakowie"],"Koszalin":["koszalin","koszalinie"],
  "Bielsko-Biała":["bielsko-biala","bielsku-bialej"],"Legionowo":["legionowo","legionowie"],"Luboń":["lubon","luboniu"],
  "Bydgoszcz":["bydgoszcz","bydgoszczy"],"Zielona Góra":["zielona gora","zielonej gorze"],"Leszno":["leszno","lesznie"],
  "Słupsk":["slupsk","slupsku"],"Kęty":["kety","ketach"],"Mońki":["monki","monkach"],"Golina":["golinie","golina"],
  "Krosno Odrzańskie":["krosno odrzanskie","krosnie odrzanskim"],"Rzeczyca":["rzeczyca","rzeczycy"],"Suszec":["suszec","suszcu"],
};
// Wągrowiec region names are review-priority hints only. Geographic confirmation
// always uses the source worksite and registry coordinates, never the buyer's HQ.
const LOCAL_HINTS=new Set(["Łekno","Jabłkowo","Owińska","Zielonka","Potasze","Czerwonak","Koziegłowy","Piła","Wysoka","Nakło nad Notecią","Żnin","Szubin","Łabiszyn","Mrocza","Janowiec Wielkopolski","Mogilno","Czarnków","Trzcianka","Sępólno Krajeńskie","Chojnice","Swarzędz","Murowana Goślina"].map(fold));
export type SearchCenter={center_lat:number;center_lon:number;radius_km:number};
export function localityPriority(notice:TenderFeedNotice,centers:readonly SearchCenter[]):number {
  const name=fold((notice.locality_query??notice.work_location??"").split(",")[0]);
  const place=PLACES.find(entry=>entry[3].some(alias=>alias===name));
  if(place&&centers.some(c=>distanceKm(c.center_lat,c.center_lon,place[1],place[2])<=Number(c.radius_km)+20))return 100;
  const nearby=centers.some(c=>distanceKm(c.center_lat,c.center_lon,52.808,17.199)<=Number(c.radius_km)+110);
  if(nearby&&LOCAL_HINTS.has(name))return 90;
  if(nearby&&["PL30","PL04"].includes(notice.region_hint??"")&&notice.locality_query)return 55;
  return notice.locality_query?10:0;
}
function namedScopeLocation(scope:string):string[] {
  const normalized=fold(scope);
  if(!TECH_TITLE.test(normalized))return [];
  const output=new Set<string>();let unresolvedMultiple=false;
  const choices=[...PLACES.map(p=>[p[0],p[3]] as const),...Object.entries(BOUNDED_ALIAS)];
  for(const [name,aliases] of choices)for(const alias of aliases){
    const escaped=alias.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    const match=new RegExp(`\\b(?:w|we|w miejscowosci|na terenie miasta|na terenie miejscowosci) ${escaped}\\b`).exec(normalized);
    if(!match)continue;
    const before=normalized.slice(Math.max(0,match.index-45),match.index),after=normalized.slice(match.index+match[0].length);
    if(/\b(?:dla|na rzecz|na potrzeby|siedziba zamawiajacego)\b/.test(before))continue;
    if(/^\s*(?:,\s*)?(?:i|oraz|lub|i okolicach)\b/.test(after))unresolvedMultiple=true;
    output.add(name);
  }
  if(unresolvedMultiple&&output.size===1)return [];
  return [...output];
}

function location(title: string, explicitPlaces: string[] = []): Partial<TenderFeedNotice> {
  const names = new Map(explicitPlaces.map((p) => [fold(p), p]));
  const explicit = [...names.values()];
  if (explicit.length > 1) return { work_location: explicit.join(", ") };
  const lookup = (s: string) => PLACES.find((entry) => (entry[3] as readonly string[]).includes(fold(s)));
  let place: Place | undefined = explicit[0] ? lookup(explicit[0]) : undefined;
  if (!explicit.length) {
    // Conservative fallback: intervention + explicit Polish location phrase
    // in the scope title. A standalone city or buyer name is not evidence.
    const normalized = fold(title);
    if (TECH_TITLE.test(normalized)) {
      const mentions = PLACES.flatMap((entry) => entry[3].flatMap((alias) => {
        const match = new RegExp(`\\b(?:w|we|w miejscowosci|na terenie miasta) ${alias}\\b`).exec(normalized);
        return match ? [{ entry, before: normalized.slice(0, match.index), after: normalized.slice(match.index + match[0].length) }] : [];
      }));
      if (mentions.length === 1 &&
          !/\b(?:dla|na rzecz|na potrzeby)\b/.test(mentions[0].before) &&
          !/^\s*(?:,\s*)?(?:i|oraz|lub|i okolicach)\b/.test(mentions[0].after)) place = mentions[0].entry;
    }
  }
  if (!place) {
    if(explicit[0])return { work_location:explicit[0],locality_query:explicit[0] };
    const scope=fold(title);
    if(TECH_TITLE.test(scope)&&/\bw (?:miejscowosci )?lekn(?:ie|o)\b/.test(scope)&&
        !/\b(?:dla|na rzecz|na potrzeby|lub|i okolicach)\b/.test(scope)){
      const county=/\bpowiat(?:u|ie)? wagrowieck(?:i|im|iego)\b/.test(scope);
      return {work_location:"Łekno",locality_query:county?"Łekno, powiat wągrowiecki":"Łekno"};
    }
    const candidates=namedScopeLocation(title);
    if(candidates.length===1)return {work_location:candidates[0],locality_query:candidates[0]};
    if(candidates.length>1)return {work_location:candidates.join(", ")};
    return {};
  }
  const [work_location, latitude, longitude] = place;
  const scope = fold(title);
  if (["Skoki", "Rogoźno", "Budzyń", "Oborniki"].includes(work_location) &&
      !/\b(?:wielkopolsk\w*|powiat(?:u|ie)? (?:wagrowieck\w*|obornick\w*|chodziesk\w*))\b/.test(scope)) {
    return { work_location, locality_query:work_location };
  }
  // The consumer applies the workspace radius to this representative locality pin.
  return { work_location, latitude, longitude, location_accuracy_km: 2 };
}

/** For textual BZP fields contained in the documented feed payload only. */
function noticeText(value: unknown): string {
  return str(value).slice(0, 512 * 1024)
    .replace(/<[^<>]{0,1000}>/g, " ")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (_all, encoded: string) => {
      const code = /^x/i.test(encoded) ? parseInt(encoded.slice(1), 16) : Number(encoded);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    .replace(/\s+/gu, " ");
}

function warsawTime(day: string, time: string) {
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

function bzpRecord(raw: JsonRecord, kind: BzpType): TenderFeedNotice | null | undefined {
  const external_id = str(raw.noticeNumber);
  const title = str(raw.orderObject);
  const tenderId = str(raw.tenderId);
  const published_at = safeISO(raw.publicationDate);
  if (!BZP_NUMBER.test(external_id) || !title || !published_at || str(raw.noticeType) !== kind) return undefined;
  const cpv = cpvCodes(raw.cpvCode);
  const is_update = kind === "NoticeUpdateNotice" || !external_id.endsWith("/01");
  const text = noticeText(raw.htmlBody);
  const prior = /Numer zmienianego ogłoszenia w BZP:\s*(\d{4}\/BZP \d{8})(?:\/(\d{2}))?(?:\s*3\.3\.\)\s*Identyfikator ostatniej wersji zmienianego ogłoszenia:\s*(\d{2}))?/i.exec(text);
  // Keep explicitly linked revisions even with no CPV, so a change can
  // match an earlier technical tender already captured by the workspace.
  // Scope matching belongs to the individual workspace, not a shared feed.
  // Prefer an explicitly labelled performance field even when unknown.
  const explicit = [...text.matchAll(/(?:miejsce realizacji zamówienia|miejsce wykonania zamówienia)\s*:\s*([^;.]{2,100})(?=[;.]|$)/gi)]
    .map((match) => match[1].trim());
  // Only the procurement scope (not the preceding buyer/address section) may
  // provide missing worksite evidence. Keep conflicting/multi-site names unpinned.
  const description=/4\.2\.2\.\)?\s*Krótki opis przedmiotu zamówienia:?\s*([\s\S]{1,14000}?)(?=4\.2\.[3-9]\.|4\.3\.|SEKCJA V|$)/i.exec(text)?.[1]??"";
  const titleLocation=location(title,explicit);
  const geo=titleLocation.work_location?titleLocation:location(description,namedScopeLocation(description));
  const reference = OCID.test(tenderId) ? tenderId : (prior?.[1] ?? external_id.slice(0, -3));
  const changedDeadline = /Termin składania ofert\s+Przed zmianą:\s*\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?\s+Po zmianie:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/i.exec(text);
  const prior_external_id = prior && (prior[2] || prior[3])
    ? `${prior[1]}/${prior[2] || prior[3]}`
    : is_update && kind === "ContractNotice" ? `${external_id.slice(0, -2)}${String(Number(external_id.slice(-2)) - 1).padStart(2, "0")}` : undefined;
  return {
    source: "bzp",
    external_id,
    reference,
    title,
    buyer: str(raw.organizationName),
    source_url: `https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/${encodeURIComponent(external_id)}`,
    ...(OCID.test(tenderId) && { procedure_url: `https://ezamowienia.gov.pl/mp-client/search/list/${tenderId}` }),
    ...(prior_external_id && { prior_external_id }),
    ...(is_update && { is_update, revision_key: external_id }),
    published_at,
    offer_deadline: (changedDeadline && warsawTime(changedDeadline[1], changedDeadline[2])) || safeISO(raw.submittingOffersDate),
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
  "publication-number", "title-proc", "buyer-name", "publication-date", "form-type",
  "procedure-identifier", "change-notice-version-identifier", "main-classification-proc",
  "additional-classification-proc", "main-classification-lot", "place-of-performance-city-proc",
  "place-of-performance-city-lot", "deadline-receipt-tender-date-lot", "deadline-receipt-tender-time-lot",
  "estimated-value-proc", "estimated-value-cur-proc",
];
const TZ_DATE = /^(\d{4}-\d{2}-\d{2})(?:[+-]\d{2}:\d{2}|Z)?$/;
const TED_NUMBER = /^\d{1,9}-\d{4}$/;
function tedRecord(raw: JsonRecord): TenderFeedNotice | null | undefined {
  const external_id = str(raw["publication-number"]);
  const title = localized(raw["title-proc"]);
  const pub = TZ_DATE.exec(str(raw["publication-date"]));
  const procedure = str(raw["procedure-identifier"]);
  const prior = str(raw["change-notice-version-identifier"]);
  if (!TED_NUMBER.test(external_id) || !title || !pub) return undefined;
  const is_update = Boolean(prior) || str(raw["form-type"]) === "change";
  const officialValue=is_update?null:tedProcedureEstimate(raw);
  const cpv = cpvCodes(raw["main-classification-proc"], raw["additional-classification-proc"], raw["main-classification-lot"]);
  // Scope matching belongs to the individual workspace, not a shared feed.
  const geo = location(title, uniq([...arr(raw["place-of-performance-city-proc"]), ...arr(raw["place-of-performance-city-lot"])]));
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
    reference: UUID.test(procedure) ? procedure : (TED_NUMBER.test(prior) ? prior : external_id),
    title,
    buyer: localized(raw["buyer-name"]),
    source_url: `https://ted.europa.eu/pl/notice/-/detail/${external_id}`,
    published_at: safeISO(raw["publication-date"]) ?? warsawTime(pub[1], "00:00"),
    offer_deadline,
    cpv,
    ...(is_update && { is_update, revision_key: external_id }),
    ...(TED_NUMBER.test(prior) && { prior_external_id: prior }),
    ...geo,
  };
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number) { super(`HTTP ${status}`); this.status = status; }
}
type RetryBudget = { remaining: number };
async function retryDelay(stop: AbortSignal) {
  stop.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(stop.reason); };
    const timer = setTimeout(() => { stop.removeEventListener("abort", onAbort); resolve(); }, RETRY_DELAY_MS);
    stop.addEventListener("abort", onAbort, { once: true });
  });
}
async function publicJson(url: string | URL, init: RequestInit, fetchImpl: typeof fetch, stop: AbortSignal, budget: RetryBudget) {
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.any([stop, AbortSignal.timeout(REQUEST_MS)]);
    try {
      timeout.throwIfAborted();
      const response = await fetchImpl(url, { ...init, signal: timeout, redirect: "error", cache: "no-store" });
      if (!response.ok) {
        try { await response.body?.cancel(); } catch { /* keep the original status */ }
        throw new HttpError(response.status);
      }
      const value: unknown = await response.json();
      timeout.throwIfAborted();
      return value;
    } catch (e) {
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

async function readBzp(from: Date, now: Date, fetchImpl: typeof fetch, province?:BzpProvince) {
  const state = collect();
  const stop = AbortSignal.timeout(FEED_MS);
  const budget = { remaining: RETRY_BUDGET };
  for (const { type, order, pages } of (province?BZP_REGIONAL_STREAMS:BZP_STREAMS)) {
    const streamStop = AbortSignal.any([stop, AbortSignal.timeout(BZP_STREAM_MS)]);
    try {
      const cursors = new Set<string>();
      let cursor = "";
      for (let page = 1; page <= pages; page++) {
        const url = new URL(BZP);
        url.search = new URLSearchParams({
          NoticeType: type,
          ...(order && { OrderType: order }),
          ...(province && { OrganizationProvince:province }),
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
      state.failures.push(`${type}${order ? "/" + order : ""}: ${detail(e)}`);
      if (stop.aborted || /HTTP (403|429)/.test(detail(e))) break;
    }
  }
  return state;
}

const tedDay = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(date).replaceAll("-", "");
async function readTed(from: Date, now: Date, fetchImpl: typeof fetch) {
  const state = collect();
  const stop = AbortSignal.timeout(FEED_MS);
  const seenPages = new Set<string>();
  const budget = { remaining: RETRY_BUDGET };
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = `(publication-date >= ${tedDay(from)} AND publication-date <= ${tedDay(now)}) AND (place-of-performance IN (POL)) AND (form-type IN (competition, change))`;
      const value = record(await publicJson(TED, {
        method: "POST",
        headers: { ...HEAD, "Content-Type": "application/json" },
        body: JSON.stringify({ query, fields: TED_FIELDS, page, limit: PAGE_SIZE, scope: "ALL", paginationMode: "PAGE_NUMBER" }),
      }, fetchImpl, stop, budget));
      if (!Array.isArray(value?.notices) || typeof value.totalNoticeCount !== "number" ||
          !Number.isSafeInteger(value.totalNoticeCount) || value.totalNoticeCount < 0 ||
          typeof value.timedOut !== "boolean") throw new Error("nieoczekiwany format odpowiedzi");
      const signature = value.notices.map((row) => str(record(row)?.["publication-number"])).join(",");
      if (signature && seenPages.has(signature)) throw new Error("powtórzona strona");
      seenPages.add(signature);
      state.pages++;
      addMapped(state, value.notices, tedRecord);
      if (value.timedOut) throw new Error("TED nie ukończył wyszukiwania");
      const expected = Math.min(PAGE_SIZE, Math.max(0, value.totalNoticeCount - (page - 1) * PAGE_SIZE));
      if (value.notices.length !== expected) throw new Error("niepełna lub niespójna strona wyników");
      if (page * PAGE_SIZE >= value.totalNoticeCount) break;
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
  const from = new Date(now.getTime() - (regional?REGIONAL_WINDOW_DAYS*24:WINDOW_HOURS) * 3600000);
  const fetchImpl = options.fetchImpl ?? fetch;
  const requested = regional?["bzp"]:uniq((options.sources ?? ["bzp", "ted"]).map((x) => x.toLowerCase().trim()));
  const reads = await Promise.all(requested.map(async (source): Promise<{ rows: TenderFeedNotice[]; status: FeedStatus }> => {
    if (source !== "bzp" && source !== "ted") return { rows: [], status: { source, status: "error", count: 0, message: "brak obsługi tego źródła" } };
    const state = await (source === "bzp" ? readBzp(from, now, fetchImpl,regional) : readTed(from, now, fetchImpl));
    const dedupe = new Map(state.notices.map((row) => [row.external_id, row]));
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
  const geocoding=options.geocodeFetchImpl||!options.fetchImpl?await enrichLocalities(options.geocodeRelevant?notices.filter(options.geocodeRelevant):notices,options.geocodeFetchImpl??fetch,20,options.geocodePriority):undefined;
  return { notices, sources: reads.map((result) => result.status), ...(geocoding&&{geocoding}) };
}
