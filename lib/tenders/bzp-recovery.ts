/** Review individually selected official BZP JSON responses, without a scan,
 * geocoding request or write. The original API deadline can reflect a later
 * amendment while the original HTML still contains the historical deadline. */
import {createHash} from "node:crypto";
import {bzpRecord,noticeText,safeISO,warsawTime} from "./scanner";
import {classifyTenderIndustries,defaultIndustries} from "./industries";
import {distanceKm,tenderScanDistance} from "./policy";
import {worksiteRanges} from "./worksite-set";

const number=/^\d{4}\/BZP \d{8}\/01$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ocid=/^ocds-148610-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_BYTES=2_000_000;
const day="(\\d{4}-\\d{2}-\\d{2})";
const time="(\\d{2}:\\d{2}(?::\\d{2})?)";
export type BzpRecoveryKind="ContractNotice"|"NoticeUpdateNotice";
export type BzpRecoveryInput={number:string;body:Buffer};
function fail(message:string):never{throw Error(message);}
function exactly<T>(matches:T[],label:string):T{if(matches.length!==1)fail("Niepotwierdzone jednoznaczne pole: "+label);return matches[0];}
function date(day:string,time:string){return warsawTime(day,time)??fail("Nieprawidłowa data lokalna.");}
export function readExactBzpResponse(input:BzpRecoveryInput,kind:BzpRecoveryKind){
 if(!number.test(input.number)||!input.body.length||input.body.length>MAX_BYTES)fail("Nieprawidłowy numer lub rozmiar BZP.");
 let data:unknown;try{data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(input.body));}catch{fail("Nieprawidłowy JSON BZP.");}
 if(!Array.isArray(data)||data.length!==1||!data[0]||typeof data[0]!=="object"||Array.isArray(data[0]))fail("Oczekiwano dokładnie jednego rekordu.");
 const raw=data[0] as Record<string,unknown>,n=bzpRecord(raw,kind);
 if(!n||n.external_id!==input.number||!ocid.test(n.reference)||typeof raw.objectId!=="string"||!uuid.test(raw.objectId)||!n.buyer||!n.title||!n.published_at)fail("Niezgodny numer, rodzaj lub identyfikator BZP.");
 const text=noticeText(raw.htmlBody);
 if(!text)fail("Brak widocznej treści ogłoszenia.");
 const heading=exactly([...text.matchAll(/Ogłoszenie nr (\d{4}\/BZP \d{8}) z dnia (\d{4}-\d{2}-\d{2})/gi)],"nagłówek ogłoszenia");
 if(heading[1]+"/01"!==input.number||heading[2]!==new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(n.published_at!)))fail("Sprzeczny nagłówek ogłoszenia.");
 if(kind==="ContractNotice"){
  const ref=exactly([...text.matchAll(/Identyfikator postępowania:\s*(ocds-148610-[a-f0-9-]{36})(?=\s|$)/gi)],"identyfikator oryginału");
  if(ref[1]!==n.reference)fail("Sprzeczna tożsamość w treści.");
 }

 const sha256=createHash("sha256").update(input.body).digest("hex");
 return {n,text,sha256,apiDeadline:safeISO(raw.submittingOffersDate)};
}
export function reviewBzpRecovery(original:BzpRecoveryInput,changes:readonly BzpRecoveryInput[],now=new Date()){
 if(changes.length>4||new Set([original.number,...changes.map(c=>c.number)]).size!==changes.length+1)fail("Maksymalnie cztery odrębne zmiany.");
 const o=readExactBzpResponse(original,"ContractNotice"),base=o.n;
 if(base.is_update)fail("Wymagany oryginał BZP.");
 const historical=exactly([...o.text.matchAll(new RegExp("8\\.1\\.\\)?\\s*Termin składania ofert:\\s*"+day+"\\s+"+time+"(?=\\s|$)","gi"))],"historyczny termin 8.1");
 const originalDeadline=date(historical[1],historical[2]);
 if(Date.parse(base.published_at!)>=Date.parse(originalDeadline)||Date.parse(base.published_at!)>now.valueOf())fail("Nieprawidłowa chronologia oryginału.");
 const revisions=changes.map(input=>{
  const c=readExactBzpResponse(input,"NoticeUpdateNotice"),n=c.n;
  if(n.reference!==base.reference||n.prior_external_id!==base.external_id||n.buyer!==base.buyer||n.title!==base.title)fail("Zmiana nie wskazuje dokładnie oryginału i tej samej procedury.");
  const pairs=[...c.text.matchAll(new RegExp("Termin składania ofert\\s+Przed zmianą:\\s*"+day+"\\s+"+time+"\\s+Po zmianie:\\s*"+day+"\\s+"+time+"(?=\\s|$)","gi"))];
  // A non-deadline amendment belongs to the reviewed history, but cannot
  // create a deadline. An apparent unparsed deadline change fails closed.
  if(pairs.length>1||(!pairs.length&&/Termin składania ofert\s+Przed zmianą/i.test(c.text)))fail("Sprzeczny lub nieczytelny termin zmiany.");
  const pair=pairs[0],before=pair?date(pair[1],pair[2]):null,after=pair?date(pair[3],pair[4]):null;
  if(n.deadline_evidence_invalid||pair&&n.offer_deadline!==after||!pair&&n.offer_deadline)fail("Niespójny termin zmiany.");
  const sections=[...c.text.matchAll(/Identyfikator sekcji zmienianego ogłoszenia:\s*SEKCJA\s+(I{1,3}|IV|V(?:I{0,3})?)(?=\s|$)/gi)].map(m=>m[1].toUpperCase());
  // A change to buyer/basic/scope sections or an unrecognized section cannot
  // prove that the original worksite remains current for automatic admission.
  // The offline deadline report can still show the linked chronology.
  const scopeReviewRequired=!sections.length||sections.length!==[...c.text.matchAll(/Identyfikator sekcji zmienianego ogłoszenia:/gi)].length||sections.some(s=>["I","II","III","IV"].includes(s))||/Miejsce realizacji zamówienia|Krótki opis przedmiotu zamówienia|Lokalizacja inwestycji/i.test(c.text);
  return {id:n.external_id,prior:n.prior_external_id,sourceUrl:n.source_url,publishedAt:n.published_at!,before,after,sha256:c.sha256,scopeReviewRequired};
 }).sort((a,b)=>Date.parse(a.publishedAt)-Date.parse(b.publishedAt));
 let effective=originalDeadline,lastPub=Date.parse(base.published_at!);
 for(const r of revisions){
  const pub=Date.parse(r.publishedAt);
  if(pub<=lastPub||pub>now.valueOf())fail("Niepotwierdzona kolejność zmian.");
  if(r.before!==null&&(r.before!==effective||!r.after||Date.parse(r.after)<=pub))fail("Brak ciągłości terminów; zweryfikuj brakujące zmiany.");
  if(r.after)effective=r.after;
  lastPub=pub;
 }
 if(!o.apiDeadline||effective!==o.apiDeadline)fail("Łańcuch zmian nie osiąga aktualnego terminu z API BZP.");
 const center={center_lat:52.808,center_lon:17.199,radius_km:60};
 const distance=base.latitude!==undefined&&base.longitude!==undefined?distanceKm(center.center_lat,center.center_lon,base.latitude,base.longitude):null;
 const range=base.worksite_set?worksiteRanges(base.worksite_set,center).worksite_range:base.location_review_status==="located"?tenderScanDistance(distance,center.radius_km,base.location_accuracy_km??null):"unknown";
 const industries=classifyTenderIndustries(base).filter(i=>defaultIndustries.includes(i));
 return {mode:"offline_review_only",sourceAuthenticity:"verify_download_origin_separately",original:{id:base.external_id,reference:base.reference,title:base.title,buyer:base.buyer,sourceUrl:base.source_url,procedureUrl:base.procedure_url,publishedAt:base.published_at,sha256:o.sha256,historicalDeadline:originalDeadline,apiDeadline:o.apiDeadline},revisions,effectiveDeadline:effective,
  disposition:Date.parse(effective)<=now.valueOf()?"expired":!industries.length?"outside_industry":range==="inside"||range==="all_inside"?"review_original":range==="outside"||range==="all_outside"?"outside_radius":"verify_worksite",
  location:{name:base.work_location,status:base.location_review_status,reason:base.location_review_reason,registry:base.location_registry,distanceKm:distance,accuracyKm:base.location_accuracy_km,range},industries,
  limitations:["Selected responses only; not a claim of complete amendment history.","No database admission, location or participation decision.","Current terms other than deadline require separate review."]};
}
