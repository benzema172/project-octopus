import { positivePln,type TenderValue } from "./value";
/** TED BT-27-Procedure; not lot, part, framework maximum, or award price.
 * ODS fields: https://docs.ted.europa.eu/ODS/latest/reuse/field-list.html
 * EForms: https://docs.ted.europa.eu/eforms/1.15/schema/all-in-one.html
 * Estimated procurement value excludes VAT (Directive 2014/24/EU, art.5;
 * 2014/25/EU, art.16). Only documented PLN values, no FX conversions.
 */
export function tedProcedureEstimate(raw:Record<string,unknown>):number|null {
  if(raw["estimated-value-cur-proc"]!=="PLN")return null;
  return positivePln(raw["estimated-value-proc"]);
}
export function tedValuePatch(amount:unknown,sourceUrl:string,now:Date):TenderValue|null {
  const value=positivePln(amount);
  if(value===null)return null;
  let url:URL;try{url=new URL(sourceUrl);}catch{return null;}
  if(url.protocol!=="https:"||url.hostname!=="ted.europa.eu"||url.username||url.password||!/^\/pl\/notice\/-\/detail\/\d{1,9}-\d{4}$/.test(url.pathname))return null;
  return {value_pln:value,value_basis:"net",value_kind:"official_estimate",value_source_url:url.href,value_evidence:"TED · BT-27-Procedure: szacunkowa wartość całego postępowania (PLN, bez VAT), nie wartość części ani cena wybranej oferty.",value_recorded_at:now.toISOString()};
}
