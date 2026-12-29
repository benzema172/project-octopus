/** Stable values persisted in the workspace scan profile. */
export const INDUSTRY_CATALOG = {
  construction: "Budowlana",
  sanitary: "Sanitarna",
  electrical: "Elektryczna",
  small_road: "Drobne roboty drogowe i ziemne",
  general_road: "Większe roboty drogowe",
  design: "Projektowanie i nadzór",
  hvac: "Wentylacja, klimatyzacja i ogrzewanie",
  telecom: "Telekomunikacja i światłowody",
} as const;
export type TenderIndustry = keyof typeof INDUSTRY_CATALOG;
export const TENDER_INDUSTRIES = Object.keys(INDUSTRY_CATALOG) as TenderIndustry[];
export const DEFAULT_TENDER_INDUSTRIES: TenderIndustry[] = ["construction", "sanitary", "electrical", "small_road", "hvac", "telecom"];
export const isTenderIndustry = (value: unknown): value is TenderIndustry =>
  typeof value === "string" && Object.hasOwn(INDUSTRY_CATALOG, value);

export const industryChoices = INDUSTRY_CATALOG;
export const defaultIndustries = DEFAULT_TENDER_INDUSTRIES;
export const isIndustry = isTenderIndustry;
export type Industry = TenderIndustry;

type IndustryNotice = { title?: string | null; cpv?: readonly string[] | null };

const fold = (s: string) => s.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "");
const words = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const includesCode = (codes: string[], pattern: RegExp) => codes.some((cpv) => pattern.test(cpv));

const infrastructure = /\b(?:autostrad|obwodnic|obwodnic[aeoy]|wez(?:el|l)[a-z]* (?:przesiadk|drog)|drog[a-z]* (?:ekspresow|krajow)|rond[oauey]\b|most|wiadukt|skrzyzowan|wez(?:el|l)[a-z]* transport)/u;
const roadTitle = /\b(?:przebudow[a-z]* ul |budow[a-z]* ul |remont[a-z]* ul |drog(?:a|i|e|ach|ami|owej|owych|owe|owy|owego)|(?:przebudow|budow|remon)[a-z]* ulic|jezdn|chodnik|parking|zjazd|rond[oauey]\b|pobocz|drogow)/u;
const widerArea = /\b(?:ob[sł]zar[a-z]*|teren[a-z]*|granic[a-z]*) (?:calej? |calym |wszystkich )?(?:miast|gmin|powiat)|\b(?:calej |calym )?(?:sieci|siecia) drog|\b(?:wszystk[a-z]* |wiel[a-z]* )drog|\b(?:caloroczn|biezac[a-z]* utrzyman|utrzyman[a-z]* biezac)/u;
const smallRoad = /\b(?:napraw[a-z]* czastkow|remont[a-z]* czastkow|latan[a-z]* (?:ubytk|dziur)|usuw[a-z]* ubytk|czastkow[a-z]* (?:napraw|remont)|drob[a-z]* robot[a-z]* drog|frezowan|prog[a-z]* zwalniajac|robot[a-z]* ziemn|wykop|przecisk|przewiert|utwardzeni[a-z]* pojedyncz|regulacj[a-z]* (?:studzien|wlaz))/u;
const works = /\b(?:budow|przebudow|rozbudow|termomoderniz|remon|rewitaliz|moderniz|robot|wykonan|montaz|instalowan|wymian|napraw|odtworzen|zagospodarowan)/u;
const designTitle = /\b(?:projektowan|opracowan[a-z]* (?:dokumentacj|projekt)|dokumentacj[a-z]* (?:techniczn|projektow)|nadzor (?:inwestorsk|autorsk|budowlan)|projekt[a-z]* (?:budowlan|wykonawcz|techniczn))|\bzaprojektuj/u;
const designOnly = /^(?:(?:uslug[a-z]* )?(?:opracowan|sporzadzen|wykonan|przygotowan)[a-z]* (?:kompletnej |wielobranzowej )?(?:dokumentacj|projekt)|projektowan|nadzor|pelnien[a-z]* (?:funkcj[a-z]* )?nadzor)/u;
const designBuild = /\bzaprojektuj i wybuduj\b|\b(?:zaprojektowan|projektowan)[a-z]* i (?:wybudowan|budow|wykonan[a-z]* robot)|\bprojekt[a-z]* i (?:wykonan[a-z]* robot|budow)|\bdokumentacj[a-z]* (?:projektow[a-z]* )?wraz z (?:realizacj[a-z]* robot|budow|wykonan[a-z]* robot)|\bw formule [a-z ]{0,30}wybuduj/u;
const supplyStart = /^(?:sukcesywn[a-z]* )?(?:dostaw|zakup|sprzedaz|dzierzaw|najem)[a-z]*\b/u;
const supplyInstallation = /\bz montaz|\bi montaz|\bz instalacj|\bi instalacj|\bz uruchomien|\bi uruchomien/u;
const commodity = /^(?:sukcesywn[a-z]* )?(?:dostaw|zakup|sprzedaz)[a-z]* (?:energ|paliw|ciepl[a]\b|komputer|samochod|zywnosc)/u;
// Medical transportation is not a sanitary installation. An explicit
// technical works title/CPV remains eligible even for healthcare facilities.
const medicalTransport = /\b(?:transport[a-z]* sanitarn[a-z]*|transport[a-z]* medyczn[a-z]*|przewoz[a-z]* (?:sanitarn[a-z]*|pacjent[a-z]*|szpiku)|transport[a-z]* (?:szpiku|pacjent[a-z]*))\b/u;
const technicalWorks=/\b(?:budow|przebudow|rozbudow|moderniz|remon|montaz|instalac|wymian|napraw|robot[a-z]* budowlan)/u;
const isMedicalService=(title:string)=>medicalTransport.test(title)&&!technicalWorks.test(title)&&!designTitle.test(title);
// A vehicle's electric propulsion is not an electrical building installation.
// Direct rolling-stock servicing (official TED 884990-2026, CPV 50222000)
// must not match only because the vehicle is called electrical. Limit the
// title-only rule to repair/maintenance of the vehicle itself, not its depot,
// track, traction power or other fixed infrastructure.
const rollingStockService = /^(?:(?:wykonan|swiadczen)[a-z]* (?:uslug[a-z]* )?)?(?:napraw|konserwacj|serwis|utrzyman|przeglad)[a-z]* (?:(?:okresow[a-z]*|rewizyjn[a-z]*|glown[a-z]*|planow[a-z]*|technicz[a-z]*|[0-9]+|p[1-5]|tym|na|poziom[a-z]*|utrzyman[a-z]*|i|oraz|konserwacj[a-z]*|napraw[a-z]*) ){0,12}(?:lokomotyw(?:a|y|e|ami|ach)?|wagon(?:u|y|ow|ami|ach)?|tabor[a-z]* kolejow[a-z]*|pojazd[a-z]* szynow[a-z]*)\b/u;
const fixedRailInfrastructure = /\b(?:instalacj|infrastruktur|torowisk|trakcji|sieci trakcyjn|lokomotywown|hala|hali|depo|rozdzieln|podstacj|budyn)[a-z]*\b/u;
const isRollingStockService = (title: string) => rollingStockService.test(title) && !fixedRailInfrastructure.test(title);
// Distinguish the action commissioned from the referenced construction asset.
// BZP 00613746: supervising a school build, not performing it.
const supervisionLead = /^(?:(?:swiadczen|wykonan)[a-z]* (?:uslug[a-z]* )?)?(?:(?:sprawowan|pelnien)[a-z]* )?(?:(?:wielobranzow[a-z]*|kompleksow[a-z]*|funkcj[a-z]*|uslug[a-z]*) ){0,3}(?:nadzor[a-z]* (?:inwestorsk|autorsk|budowlan)|inwestor[a-z]* zastepcz)/u;
// BZP 00614099: recurrent removal of sludge, not installation works.
const sludgeCollection = /^(?:(?:swiadczen|wykonan)[a-z]* (?:uslug[a-z]* )?)?(?:wywoz|odbior|transport|usuwan|zagospodarowan)[a-z]*(?: (?:i|oraz) (?:wywoz|odbior|transport|usuwan|zagospodarowan)[a-z]*)? (?:(?:ustabilizowan[a-z]*|komunaln[a-z]*|odwodnion[a-z]*|nadmiern[a-z]*) ){0,4}osad[a-z]* sciekow[a-z]*\b/u;
// BZP 00616109: security and alarm supervision of pump-station
// buildings, not maintenance of their water installations. Keep mixed
// technical contracts and explicit pump/equipment maintenance eligible.
const securityServiceLead = /^(?:(?:swiadczen|wykonan)[a-z]* (?:uslug[a-z]* )?)?(?:uslug[a-z]* )?ochron[a-z]* (?:osob|mien|budyn|obiekt|fizyczn)/u;
const securityActivity = /\b(?:monitoring|monitorowan)[a-z]* (?:system[a-z]* alarm|sygnal[a-z]* alarm|budyn|obiekt)|\bpatrol[a-z]*\b/u;
const directEquipmentMaintenance = /\bkonserwacj[a-z]* (?:pomp|instalacj|urzadzen|sieci|rozdzieln|wodociag)/u;
const isSecurityOnly = (title:string,codes:string[]) => securityServiceLead.test(title)&&securityActivity.test(title)&&
  !technicalWorks.test(title)&&!directEquipmentMaintenance.test(title)&&codes.every(code=>/^7971/.test(code));
// TED 885706: modernization of a register of buildings, not the buildings.
const cadastralRecords = /^(?:(?:wykonan|przeprowadzen)[a-z]* )?(?:modernizacj|aktualizacj|cyfryzacj|digitalizacj)[a-z]* (?:kompleksow[a-z]* )?ewidencj[a-z]* grunt[a-z]* i budyn[a-z]*\b/u;
const sanitary = /\b(?:sanitarn|wodociag|kanaliz|przepompown|pompown|oczyszczal|hydrant|wod kan|instalacj[a-z]* (?:wodn|gazow)|uzdatnian[a-z]* wod|stacj[a-z]* uzdatnian|sieci[a-z]* gazow|odwodnien)/u;
const electrical = /\b(?:elektrycz|elektroenerget|oswietleni|rozdzieln|fotowolta|stacj[a-z]* transformator|zasilani[a-z]* elektrycz)/u;
const hvac = /\b(?:wentylacj|klimatyzacj|hvac\b|kotlown|pompa ciepla|pompy ciepla|pomp ciepla|sie(?:c|ci)[a-z]* ciepl|ogrzewan|wezl[a-z]* ciepl|centraln[a-z]* ogrzew)/u;
const telecom = /\b(?:swiatlow|teletechn|telekomunik|fiber\b|kanalizacj[a-z]* kablow)/u;
const buildingScope = /\b(?:budow|przebudow|rozbudow|termomoderniz|remon|rewitaliz|moderniz|wykonan|wymian|zagospodarowan)[a-z]* (?:istniejac[a-z]* |now[a-z]* |czesci[a-z]* |zespol[a-z]* )?(?:budyn|budowlan|budowli|szkol|przedszkol|swietlic|hal(?:a|i|e)\b|szatni|garaz|boisk|orlik|obiekt|dach|elewacj|pomieszczen|teren|park)/u;
const building = /\b(?:budyn|budowlan|budowli|szkol|przedszkol|swietlic|hal(?:a|i|e)\b|szatni|garaz|boisk|orlika\b|obiekt|dach|elewacj|pomieszczen|termomoderniz|rewitaliz|remont[a-z]* ogolnobudowlan|zagospodarowan[a-z]* (?:teren|park))/u;
const hardWideRoad = /\b(?:autostrad|obwodnic|wez(?:el|l)[a-z]* (?:przesiadk|drog)|drog[a-z]* (?:ekspresow|krajow)|wiadukt|most)/u;

export function classifyTenderIndustries(notice: IndustryNotice): TenderIndustry[] {
  const title = words(notice.title ?? "");
  const codes = (notice.cpv ?? []).flatMap((cpv) => typeof cpv === "string" && /^\d{8}(?:-\d)?$/.test(cpv.trim()) ? [cpv.trim().slice(0, 8)] : []);
  const workCode = includesCode(codes, /^45/);
  if (isSecurityOnly(title,codes) || ((isMedicalService(title) || isRollingStockService(title) || (sludgeCollection.test(title) && !technicalWorks.test(title))) && !workCode) || commodity.test(title) || (supplyStart.test(title) && !supplyInstallation.test(title))) return [];
  const found = new Set<TenderIndustry>();
  const supervisionCode = includesCode(codes, /^715[24]/);
  const designCode = supervisionCode || includesCode(codes, /^(?:712[245]|713[125])/);
  const designEvidence = designTitle.test(title) || supervisionLead.test(title) || designCode;
  const combined = designBuild.test(title);
  if (designEvidence) found.add("design");
  if (!workCode && cadastralRecords.test(title)) return designCode ? ["design"] : [];
  if (!combined && (designOnly.test(title) || (!workCode && (supervisionLead.test(title) || supervisionCode || (designCode && !works.test(title)))))) return [...found];

  const tel = telecom.test(title) || includesCode(codes, /^(?:45231[6-7]|452323|45314)/);
  const hv = hvac.test(title) || includesCode(codes, /^(?:4523214|45331|50720000|50730000)/);
  const san = (sanitary.test(title) && !/\bkanalizacj[a-z]* kablow/u.test(title))
    || includesCode(codes, /^(?:452313|45232(?:1[1-3]|4)|4533(?:00|2|3))/);
  const electricalWork = electrical.test(title) || includesCode(codes, /^(?:452322|4531(?!4)|50232100)/);
  if (tel) found.add("telecom");
  if (hv) found.add("hvac");
  if (san) found.add("sanitary");
  if (electricalWork) found.add("electrical");

  const road = infrastructure.test(title) || roadTitle.test(title) || includesCode(codes, /^(?:45233[12]|45234)/);
  const genericExcavation = smallRoad.test(title) && !road && !tel && !san && !electricalWork && !hv;
  const limitedFiberWorks = tel && !road && works.test(title) && !/\b(?:backbone|szkieletow|wojewodz|ponadregional)/u.test(title);
  if (road && !infrastructure.test(title) && !widerArea.test(title) && smallRoad.test(title)) found.add("small_road");
  else if (road) found.add("general_road");
  if (genericExcavation || limitedFiberWorks) found.add("small_road");

  const constructionCode = includesCode(codes, /^(?:4521|4526|4532|454)/);
  // A generic CPV 45000000 or road title is not evidence of small or building works.
  if (!hardWideRoad.test(title) && ((building.test(title) && works.test(title) && !designOnly.test(title) &&
    (buildingScope.test(title) || (!road && !san && !tel && !hv && !electricalWork))) ||
    (!road && (constructionCode || (workCode && !san && !tel && !hv && !electricalWork && !genericExcavation))))) {
    found.add("construction");
  }
  return TENDER_INDUSTRIES.filter(industry => found.has(industry));
}

/** Explicit additions, not regexes: up to 30 normalized whole-word phrases, 3–70 characters. */
export function tenderKeywordMatches(title: string, keywords: readonly string[]): boolean {
  const phrase = words(title);
  if (!phrase || commodity.test(phrase) || isMedicalService(phrase) || isRollingStockService(phrase)) return false;
  return keywords.slice(0, 30).some((keyword) => {
    if (typeof keyword !== "string" || keyword.trim().length > 70) return false;
    const label = words(keyword);
    return label.length >= 3 && /\p{L}/u.test(label) && (` ${phrase} `).includes(` ${label} `);
  });
}

export function matchesTenderIndustry(
  notice: IndustryNotice, industries: readonly string[] = DEFAULT_TENDER_INDUSTRIES, keywords: readonly string[] = [],
): boolean {
  return classifyTenderIndustries(notice).some(industry => industries.includes(industry)) ||
    tenderKeywordMatches(notice.title ?? "", keywords);
}
