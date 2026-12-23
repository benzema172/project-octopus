import {positivePln,type TenderValue} from "./value";
/** Official BZP ContractNotice, section IV/4.1.5 only.
 * Pzp art.28 defines statutory estimated order value net of VAT:
 * https://ekomentarzpzp.uzp.gov.pl/prawo-zamowien-publicznych/art-28
 * Not budget, award, threshold, plan, wadium or a value from free-text scope.
 */
const original=/^\d{4}\/BZP \d{8}\/01$/;
const flat=(s:string)=>s.replace(/<[^<>]{0,1000}>/g," ").replace(/&(?:nbsp|#160|#8239);/gi," ").replace(/\s+/gu," ").trim();
export function bzpProcedureEstimate(raw:Record<string,unknown>):number|null{
  if(raw.noticeType!=="ContractNotice"||typeof raw.noticeNumber!=="string"||!original.test(raw.noticeNumber)||typeof raw.htmlBody!=="string"||raw.htmlBody.length>512*1024)return null;
  const html=raw.htmlBody.replace(/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>/gi,"");
  // Actual official htmlBody has a section heading followed by labeled h3
  // fields. Restrict to the general, not lot/description part of section IV.
  const sections=[...html.matchAll(/<h2\b[^>]*>\s*SEKCJA IV\s*[–—-]\s*PRZEDMIOT ZAMÓWIENIA\s*<\/h2>/giu)];
  if(sections.length!==1)return null;
  const rest=html.slice((sections[0].index??0)+sections[0][0].length);
  const end=/<h3\b[^>]*>\s*4\.2\.\s*Informacje szczegółowe odnoszące się do przedmiotu zamówienia\s*:\s*<\/h3>/iu.exec(rest);
  if(!end||end.index>25000)return null;
  const headers=[...rest.slice(0,end.index).matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/giu)].map(m=>flat(m[1]));
  const field=(num:string)=>headers.filter(h=>h.startsWith(num+" ")||h.startsWith(num+":"));
  const value=field("4.1.5.)");
  const divisions=field("4.1.4.)"),lots=field("4.1.8.)");
  if(value.length!==1||divisions.length!==1||lots.length!==1||
    divisions[0]!=="4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: Nie"||
    lots[0]!=="4.1.8.) Możliwe jest składanie ofert częściowych: Nie")return null;
  // Exact PLN, canonical optional space thousands groups and decimal comma
  // with two digits; never interpret mixed locale, abbreviations or ranges.
  const m=/^4\.1\.5\.\) Wartość zamówienia: (\d{1,12}|\d{1,3}(?: \d{3}){1,3})(?:,(\d{2}))? PLN$/u.exec(value[0]);
  if(!m)return null;
  return positivePln(m[1].replace(/ /g,"")+(m[2]?"."+m[2]:""));
}
export function bzpValuePatch(amount:unknown,externalId:string,sourceUrl:string,now:Date):TenderValue|null{
 const value=positivePln(amount);if(value===null||!original.test(externalId))return null;
 const prefix="https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/";
 const exactLegacy=prefix+encodeURIComponent(externalId);
 const canonical=/^https:\/\/ezamowienia\.gov\.pl\/mo-client-board\/bzp\/notice-details\/id\/[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$/;
 if(sourceUrl!==exactLegacy&&!canonical.test(sourceUrl))return null;
 return {value_pln:value,value_basis:"net",value_kind:"official_estimate",value_source_url:sourceUrl,value_evidence:"BZP · 4.1.5 Wartość zamówienia: "+new Intl.NumberFormat("pl-PL",{minimumFractionDigits:2,maximumFractionDigits:2}).format(value)+" PLN (netto, art. 28 Pzp; nie budżet ani cena oferty).",value_recorded_at:now.toISOString()};
}
