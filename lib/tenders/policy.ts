import { defaultIndustries, type Industry } from "./industries";
export const tenderStatuses = ["new", "formal", "observed", "detailed", "priced", "submitted", "rejected", "archived"] as const;
export type TenderStatus = typeof tenderStatuses[number];
export const sourceChoices = ["bzp", "ted"] as const;
export const MAX_RADIUS_KM = 150;
export const defaults = {
  enabled: false, radius_km: 40, center_lat: 52.808, center_lon: 17.199, area_label: "Wągrowiec",
  keywords: [] as string[], sources: ["bzp"] as string[], industries: [...defaultIndustries] as Industry[],
};
const transitions: Record<TenderStatus, TenderStatus[]> = {
  new: ["formal", "observed", "rejected", "archived"],
  observed: ["formal", "rejected", "archived"],
  formal: ["detailed", "observed", "rejected", "archived"],
  detailed: ["priced", "formal", "observed", "rejected", "archived"],
  priced: ["submitted", "detailed", "archived", "rejected"],
  submitted: ["archived"],
  rejected: ["formal", "observed", "archived"],
  archived: ["observed"],
};
export function canTransitionTender(from: TenderStatus, to: TenderStatus) {
  return from === to || (transitions[from]?.includes(to) ?? false);
}
export function hasRecordedTenderOffer(checklist:unknown){
  if(!checklist||typeof checklist!=="object"||Array.isArray(checklist))return false;
  const record=(checklist as Record<string,unknown>).offer_record;
  return !!record&&typeof record==="object"&&!Array.isArray(record);
}
export function questionDraftingAvailable(status: TenderStatus) {
  return status === "detailed" || status === "priced";
}
export function distanceKm(a: number, b: number, c: number, d: number) {
  const rad = Math.PI / 180;
  const h = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h))) * 100) / 100;
}
const localFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
export function warsawSlot(now: Date) {
  const parts = Object.fromEntries(localFormatter.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
export function externalLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function tenderScanDistance(distance: number | null, radius: number, accuracy: number | null){
  if(distance===null)return "unknown";
  const limit=Number(radius),margin=Number(accuracy??0);
  if(!Number.isFinite(limit)||!Number.isFinite(margin))return "unknown";
  if(distance>limit+margin)return "outside";
  if(margin>0&&distance+margin>=limit)return "borderline";
  return "inside";
}

/** Procurement plans are checked once on Sunday in the existing Warsaw daily slot. */
export function tenderPlanScanDay(now:Date){return new Date(warsawSlot(now).date+"T12:00:00Z").getUTCDay()===0;}
