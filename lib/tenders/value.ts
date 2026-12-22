/** Tender size is an informational tier, never a quote, wadium or a currency conversion. */
export const VALUE_MAX_PLN = 100_000_000_000;
export const DEFAULT_VALUE_THRESHOLDS = {value_low_max_pln:500_000,value_mid_max_pln:2_000_000} as const;
export type ValueThresholds = {value_low_max_pln:number;value_mid_max_pln:number};
export type StoredValueThresholds = Partial<{[K in keyof ValueThresholds]:number|string|null}>;
export type ValueBasis = "net"|"gross";
export const VALUE_KINDS = ["official_estimate","buyer_budget","manual_verified"] as const;
export type ValueKind = typeof VALUE_KINDS[number];
export type ValueTier = "$"|"$$"|"$$$";
export type TenderValue = {
  value_pln?: number|string|null; value_basis?:ValueBasis|null; value_kind?:ValueKind|null;
  value_source_url?:string|null; value_evidence?:string|null; value_recorded_at?:string|null;
  value_tier?:ValueTier|null;
};
export type ValueInput = {amount_pln:number;basis:ValueBasis;kind:ValueKind;source_url:string;evidence:string;confirmed:true};
const BASIS_LABELS:Record<ValueBasis,string>={net:"netto",gross:"brutto"};
export const VALUE_KIND_LABELS:Record<ValueKind,string>={official_estimate:"Oficjalne oszacowanie",buyer_budget:"Opublikowany budżet zamawiającego",manual_verified:"Ręcznie potwierdzona wartość"};
function isKind(x:unknown):x is ValueKind{return typeof x==="string"&&(VALUE_KINDS as readonly string[]).includes(x);}
function isBasis(x:unknown):x is ValueBasis{return x==="net"||x==="gross";}
/** PostgreSQL numeric columns may arrive as numbers or exact decimal strings. */
export function positivePln(value:unknown):number|null {
  if(typeof value==="string"&&!/^\d{1,12}(?:\.\d{1,2})?$/.test(value.trim()))return null;
  if(typeof value!=="number"&&typeof value!=="string")return null;
  const n=Number(value);
  if(!Number.isFinite(n)||n<=0||n>VALUE_MAX_PLN)return null;
  const cents=Math.round(n*100);
  return Math.abs(n*100-cents)<=Math.max(1e-7,Number.EPSILON*n*100*4)?cents/100:null;
}
export function parseValueThresholds(raw:unknown):ValueThresholds|null {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const x=raw as Record<string,unknown>,low=positivePln(x.value_low_max_pln),mid=positivePln(x.value_mid_max_pln);
  return low!==null&&mid!==null&&low<mid?{value_low_max_pln:low,value_mid_max_pln:mid}:null;
}
export function valueThresholds(raw:unknown):ValueThresholds{return parseValueThresholds(raw)??{...DEFAULT_VALUE_THRESHOLDS};}
export function valueBasisLabel(value:unknown):string|null{return isBasis(value)?BASIS_LABELS[value]:null;}
function verifiedSource(value:unknown):string|null {
  if(typeof value!=="string"||value.length>2048)return null;
  try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&u.hostname?u.href:null;}catch{return null;}
}
function evidenceText(value:unknown):string|null{return typeof value==="string"&&value.trim().length>0&&value.trim().length<=1000?value.trim():null;}
export function parseTenderValue(raw:unknown):ValueInput|null {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const x=raw as Record<string,unknown>,amount=positivePln(x.amount_pln),source=verifiedSource(x.source_url),evidence=evidenceText(x.evidence);
  if(amount===null||!isBasis(x.basis)||!isKind(x.kind)||!source||!evidence||x.confirmed!==true||x.kind==="buyer_budget"&&x.basis!=="gross")return null;
  return{amount_pln:amount,basis:x.basis,kind:x.kind,source_url:source,evidence,confirmed:true};
}
/** Unknown/partial evidence never generates a badge; no use of estimate rows, award or wadium. */
export function classifyTenderValue(tender:TenderValue, thresholds?:StoredValueThresholds|null):ValueTier|null {
  const amount=positivePln(tender.value_pln);
  if(amount===null||!isBasis(tender.value_basis)||!isKind(tender.value_kind)||!verifiedSource(tender.value_source_url)||!evidenceText(tender.value_evidence)||!tender.value_recorded_at||!Number.isFinite(Date.parse(tender.value_recorded_at))||(tender.value_kind==="buyer_budget"&&tender.value_basis!=="gross"))return null;
  const t=valueThresholds(thresholds);
  return amount<=t.value_low_max_pln?"$":amount<=t.value_mid_max_pln?"$$":"$$$";
}
export function withTenderValueTier<T extends TenderValue>(row:T, thresholds?:StoredValueThresholds|null){return {...row,value_tier:classifyTenderValue(row,thresholds)};}
