/** Official SL.MT.007 dictionary, organization (buyer) province only.
 * https://ezamowienia.gov.pl/pl/integracja/ – Appendix 3.
 * Never infer the construction location from this value.
 */
export const BZP_PROVINCES={PL02:"dolnośląskie",PL04:"kujawsko-pomorskie",PL06:"lubelskie",PL08:"lubuskie",PL10:"łódzkie",PL12:"małopolskie",PL14:"mazowieckie",PL16:"opolskie",PL18:"podkarpackie",PL20:"podlaskie",PL22:"pomorskie",PL24:"śląskie",PL26:"świętokrzyskie",PL28:"warmińsko-mazurskie",PL30:"wielkopolskie",PL32:"zachodniopomorskie"} as const;
export type BzpProvince=keyof typeof BZP_PROVINCES;
export function isBzpProvince(value:unknown):value is BzpProvince{return typeof value==="string"&&Object.prototype.hasOwnProperty.call(BZP_PROVINCES,value);}
export const REGIONAL_WINDOW_DAYS=14;

/** Each additional scan covers one rolling publication interval; no unbounded dates. */
export const REGIONAL_WINDOWS = {
  recent: { label:"Ostatnie 14 dni",olderDays:14,newerDays:0,group:"recent" },
  "d15-22": { label:"15–22 dni temu (z nakładką)",olderDays:22,newerDays:14,group:"15-30" },
  "d23-30": { label:"23–30 dni temu",olderDays:30,newerDays:22,group:"15-30" },
  "d31-40": { label:"31–40 dni temu",olderDays:40,newerDays:30,group:"31-60" },
  "d41-50": { label:"41–50 dni temu",olderDays:50,newerDays:40,group:"31-60" },
  "d51-60": { label:"51–60 dni temu",olderDays:60,newerDays:50,group:"31-60" },
} as const;
export type RegionalWindow=keyof typeof REGIONAL_WINDOWS;
export const DEFAULT_REGIONAL_WINDOW:RegionalWindow="recent";
export function isRegionalWindow(value:unknown):value is RegionalWindow {
  return typeof value==="string"&&Object.prototype.hasOwnProperty.call(REGIONAL_WINDOWS,value);
}
const warsawDate=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"});
const warsawOffset=new Intl.DateTimeFormat("en",{timeZone:"Europe/Warsaw",timeZoneName:"longOffset"});
function warsawMidnight(civilUtc:number){
  // 00:00 local does not fall in Poland's clock-change interval (02:00/03:00).
  const zone=warsawOffset.formatToParts(new Date(civilUtc)).find(part=>part.type==="timeZoneName")?.value;
  const offset=/^GMT([+-])(\d{2}):(\d{2})$/.exec(zone??"");
  if(!offset)throw new Error("Nie ustalono czasu polskiego");
  return civilUtc-(offset[1]==="+"?1:-1)*(Number(offset[2])*60+Number(offset[3]))*60000;
}
export function regionalWindowRange(window:RegionalWindow, now:Date) {
  if(!isRegionalWindow(window)||!Number.isFinite(now.getTime()))throw new Error("Nieprawidłowy przedział publikacji BZP");
  const {olderDays,newerDays}=REGIONAL_WINDOWS[window];
  // Preserve the deployed rolling recent window exactly. Older slices anchor to
  // the current Warsaw day's start so requests minutes apart never leave gaps.
  if(window===DEFAULT_REGIONAL_WINDOW)return {from:new Date(now.getTime()-olderDays*86400000),to:now};
  const parts=Object.fromEntries(warsawDate.formatToParts(now).map(({type,value})=>[type,value]));
  const civil=Date.parse(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  const anchor=warsawMidnight(civil),nextAnchor=warsawMidnight(civil+86400000);
  // Deliberate overlap of up to a local day with recent, even on a 25h day.
  // The existing unique case/revision keys deduplicate it safely.
  return {from:new Date(anchor-olderDays*86400000),to:new Date((window==="d15-22"?nextAnchor:anchor)-newerDays*86400000)};
}
/** Legacy recent key intentionally unchanged, so explicit recent cannot duplicate old runs. */
export function regionalRunKey(province:BzpProvince,window:RegionalWindow,date:string) {
  return window==="recent"?`regional:${province}:${date}`:`regional:${province}:${window}:${date}`;
}
