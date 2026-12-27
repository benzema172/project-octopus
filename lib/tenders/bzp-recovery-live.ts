/** Server-side, operator-selected BZP recovery. No database or scanning
 * operations here: fixed individual GETs only during an authenticated preview.
 * The caller must enforce authorization, provider cooldown and confirmation. */
import {createHash} from "node:crypto";
import {reviewBzpRecovery,readExactBzpResponse,type BzpRecoveryInput,type BzpRecoveryKind} from "./bzp-recovery";
import {bzpValuePatch} from "./bzp-value";
import {readNoticePlanReference} from "./notice-plan-references";
import {warsawTime} from "./scanner";
import {foldPlace,qualifiersFromTerc} from "./prng-registry";
import {uldkParcelUrl,validParcelCandidate,parseUldkParcel,type ParcelCandidate,type ParcelResolution} from "./worksite-parcel";
import {capWagrowiecScope,isWagrowiecCenter} from "./wagrowiec-source-scope";
import {distanceKm,tenderScanDistance} from "./policy";
import {matchesTenderIndustry,classifyTenderIndustries} from "./industries";
import type {ScanSettings} from "./run-scan";
const NUMBER=/^\d{4}\/BZP \d{8}\/01$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const PARCEL=/^\d{6}_[1-9]\.\d{4}(?:\.AR_\d{1,4})?\.\d{1,6}(?:\/\d{1,6})?$/;
const LOCAL_DAY=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"});
const MAX_BYTES=2_000_000;
const HEAD={"Accept":"application/json","User-Agent":"TenderLoop/1.0 (Project Octopus; exact notice recovery)"};
export class BzpRecoveryError extends Error{}
const reject=(message:string):never=>{throw new BzpRecoveryError(message)};
export type ExactBzpSelection={number:string;day:string};
export type ExactBzpRecoveryProfile=ScanSettings&{updated_at:string};
function validateSelection(value:unknown,now:Date):ExactBzpSelection{
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).sort().join(",")!=="day,number")reject("Podaj numer BZP i datę publikacji.");
 const {number,day}=value as ExactBzpSelection;
 if(typeof number!=="string"||!NUMBER.test(number)||typeof day!=="string"||!DATE.test(day)||number.slice(0,4)!==day.slice(0,4)||!warsawTime(day,"00:00")||day>LOCAL_DAY.format(now))reject("Nieprawidłowy numer lub data publikacji.");
 return {number,day};
}
export function exactBzpSelection(value:unknown,now=new Date()){
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!["original","changes","parcelId"].includes(k)))reject("Nieprawidłowy wybór ogłoszeń.");
 const v=value as {original:unknown;changes?:unknown;parcelId?:unknown};
 const original=validateSelection(v.original,now);
 if(!Array.isArray(v.changes)||v.changes.length>4)reject("Wybierz najwyżej cztery zmiany.");
 const changes=(v.changes as unknown[]).map((c:unknown)=>validateSelection(c,now));
 if(new Set([original.number,...changes.map(c=>c.number)]).size!==changes.length+1||changes.some(c=>c.day<original.day))reject("Powtórzony numer lub zmiana przed oryginałem.");
 const parcelId=v.parcelId==null||v.parcelId===""?null:v.parcelId;
 if(parcelId!==null&&(typeof parcelId!=="string"||!PARCEL.test(parcelId)))reject("Nieprawidłowy pełny identyfikator działki.");
 return {original,changes,parcelId:parcelId as string|null};
}
function exactUrl(s:ExactBzpSelection,kind:BzpRecoveryKind){
 // Official documented NoticeNumber + NoticeType, single civil day only.
 const nextDay=new Date(Date.parse(s.day+"T12:00:00Z")+86400000).toISOString().slice(0,10);
 const from=warsawTime(s.day,"00:00")!,to=warsawTime(nextDay,"00:00")!;
 const url=new URL("https://ezamowienia.gov.pl/mo-board/api/v1/notice");
 url.search=new URLSearchParams({NoticeNumber:s.number,NoticeType:kind,PublicationDateFrom:from,PublicationDateTo:to,PageSize:"2"}).toString();
 return url;
}
async function boundedBody(response:Response,limit:number,signal:AbortSignal,types:readonly string[],url:string){
 const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase(),length=response.headers.get("content-length");
 if(!response.ok||response.redirected||response.url&&response.url!==url||!response.body||!types.includes(mime??"")||length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)){
  await response.body?.cancel();reject("Źródło niedostępne, nieprawidłowy typ lub przekroczony limit; bez ponowienia.");
 }
 const reader=response.body!.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();reject("Przekroczono limit danych źródłowych.");}chunks.push(value);}}finally{reader.releaseLock();}
 return Buffer.concat(chunks,total);
}
export async function fetchExactBzpNotice(selection:ExactBzpSelection,kind:BzpRecoveryKind,fetcher:typeof fetch=fetch,now=new Date(),parentSignal?:AbortSignal):Promise<BzpRecoveryInput>{
 const s=validateSelection(selection,now),url=exactUrl(s,kind),timeout=AbortSignal.timeout(8000),signal=parentSignal?AbortSignal.any([timeout,parentSignal]):timeout;
 const response=await fetcher(url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:HEAD,signal});
 const body=await boundedBody(response,MAX_BYTES,signal,["application/json"],url.href);
 const input={number:s.number,body};
 const reviewed=readExactBzpResponse(input,kind);
 if(LOCAL_DAY.format(new Date(reviewed.n.published_at!))!==s.day)reject("Nie potwierdzono wskazanej daty publikacji.");
 return input;
}
type ParcelHint={commune:string;region:string;parcel:string};
function parcelHint(title:string,text:string):ParcelHint|null{
 // Only a single actual procurement scope description, never buyer data.
 const scopes=[...text.matchAll(/(?:4\.2\.2\.\)?\s*)?Krótki opis przedmiotu zamówienia:?\s*([\s\S]{1,14000}?)(?=4\.2\.[3-9]\.|4\.3\.|SEKCJA V|$)/gi)];
 const communes=[...title.matchAll(/\bgmin(?:a|ie|y)\s+([\p{Lu}][\p{L}-]*(?: [\p{Lu}][\p{L}-]*){0,2})(?=\s*[–—,.;)]|$)/gu)];
 if(scopes.length!==1||communes.length!==1)return null;
 const scope=scopes[0][1];
 const candidates=[...scope.matchAll(/\bInwestycja zlokalizowana jest w [\p{L} -]{2,80}? na działce o numerze ewidencyjnym (\d{1,6}(?:\/\d{1,6})?)\s*\(obręb ewidencyjny:\s*([\p{L} -]{2,80})\)/giu)];
 if(candidates.length!==1||/\b(?:działki|działkach|odcinek|przebieg trasy)\s*(?:nr\.?|numer(?:y)?|ewidencyjn\p{L}*)?\s*\d+/iu.test(scope))return null;
 return {commune:communes[0][1].trim(),parcel:candidates[0][1],region:candidates[0][2].trim()};
}
const normalized=(s:string)=>foldPlace(s).replace(/^(?:gmina|powiat)\s+/u,"").replace(/\s*\((?:miasto|gmina miejska|gmina wiejska)\)\s*$/u,"");
export function exactParcelCandidate(original:BzpRecoveryInput,id:string){
 const {n,text}=readExactBzpResponse(original,"ContractNotice"),hint=parcelHint(n.title,text);
 const candidate:ParcelCandidate={kind:"id",id,parcel:id.split(".").at(-1)??"",source:"opis przedmiotu zamówienia"};
 if(!hint||!validParcelCandidate(candidate)||candidate.parcel!==hint.parcel)reject("Ogłoszenie nie potwierdza jednoznacznego numeru działki i gminy.");
 const admin=qualifiersFromTerc(id.slice(0,6)+id[7]);
 if(!admin.commune||normalized(admin.commune)!==normalized(hint!.commune))reject("Identyfikator działki nie jest w gminie robót wskazanej w ogłoszeniu.");
 return {candidate,hint:hint!};
}
export type ExactParcelEvidence={point:Extract<ParcelResolution,{status:"located"}>;sha256:string;sourceUrl:string};
export async function fetchExactParcelEvidence(original:BzpRecoveryInput,id:string,fetcher:typeof fetch=fetch,parentSignal?:AbortSignal):Promise<ExactParcelEvidence>{
 const {candidate,hint}=exactParcelCandidate(original,id),url=uldkParcelUrl(candidate)!;
 const timeout=AbortSignal.timeout(5000),signal=parentSignal?AbortSignal.any([timeout,parentSignal]):timeout;
 const response=await fetcher(url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{Accept:"text/plain","User-Agent":HEAD["User-Agent"]},signal});
 const bytes=await boundedBody(response,200_000,signal,["text/plain"],url.href),body=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 const point=parseUldkParcel(200,body,candidate);
 if(point.status!=="located")reject("Nie potwierdzono dokładnej działki w rejestrze GUGiK.");
 const fields=body.trim().split(/\r?\n/)[1]?.split("|");
 if(!fields||normalized(fields[3])!==normalized(hint.commune)||normalized(fields[4])!==normalized(hint.region)||fields[5]!==hint.parcel)reject("Działka nie odpowiada obrębowi i gminie robót z ogłoszenia.");
 return {point:point as Extract<ParcelResolution,{status:"located"}>,sha256:createHash("sha256").update(bytes).digest("hex"),sourceUrl:url.href};
}
/** A provider-sourced draft only. Even a verified location/chain does not
 * authorize admission or imply complete non-deadline amendment history. */
export function prepareExactBzpDraft(original:BzpRecoveryInput,changes:readonly BzpRecoveryInput[],rawProfile:ExactBzpRecoveryProfile,parcel:ExactParcelEvidence|null,now=new Date()){
 const profile=capWagrowiecScope(rawProfile);
 if(!profile.enabled||!profile.sources.includes("bzp")||!isWagrowiecCenter(profile)||!profile.updated_at||profile.radius_km<1||profile.radius_km>60)reject("Wymagany zapisany profil BZP Wągrowiec do 60 km.");
 const review=reviewBzpRecovery(original,changes,now),notice=readExactBzpResponse(original,"ContractNotice").n;
 if(review.revisions.some(r=>r.scopeReviewRequired))reject("Zmiana dotyczy zakresu, danych podstawowych lub niejednoznacznej sekcji. Wymaga ręcznej weryfikacji miejsca robót.");
 if(Date.parse(review.effectiveDeadline)<=now.valueOf()||!matchesTenderIndustry(notice,profile.industries,profile.keywords))reject("Postępowanie zakończone lub poza zapisanym zakresem branż.");
 // A parcel supplied by the server lookup must be independently associated
 // with this original notice; no caller-provided coordinates are accepted.
 if(parcel){
  const checked=exactParcelCandidate(original,parcel.point.id);
  if(parcel.sourceUrl!==uldkParcelUrl(checked.candidate)?.href||!/^([a-f0-9]{64})$/.test(parcel.sha256))reject("Niespójne źródło dowodu działki.");
 }
 if(notice.worksite_set)reject("Wiele miejsc robót wymaga osobnej weryfikacji.");
 const point=parcel?.point??notice;
 const address=point.work_location,lat=point.latitude,lon=point.longitude,accuracy=point.location_accuracy_km,registry=point.location_registry;
 if(!parcel&&notice.location_review_status!=="located")reject("Miejsce robót nadal wymaga weryfikacji.");
 if(!address||lat===undefined||lon===undefined||accuracy===undefined||!registry||!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isFinite(accuracy))reject("Brak potwierdzonego miejsca robót.");
 const distance=distanceKm(profile.center_lat,profile.center_lon,lat!,lon!);
 if(tenderScanDistance(distance,profile.radius_km,accuracy!)!=="inside")reject("Miejsce robót nie jest pewnie w zapisanym promieniu.");
 const facts={officialValue:bzpValuePatch(notice.official_value_pln,notice.external_id,notice.source_url,now)?.value_pln??null,plan:readNoticePlanReference(notice.official_plan_reference)};
 const draft={mode:"exact_provider_preview",original:review.original,revisions:review.revisions,effectiveDeadline:review.effectiveDeadline,facts,
  worksite:address,latitude:lat,longitude:lon,accuracyKm:accuracy,distanceKm:distance,registry,industries:classifyTenderIndustries(notice),
  parcel:parcel?{id:parcel.point.id,sha256:parcel.sha256,sourceUrl:parcel.sourceUrl}:null,
  settingsVersion:profile.updated_at,limitations:review.limitations};
 return {...draft,digest:createHash("sha256").update(JSON.stringify(draft)).digest("hex")};
}
 
/** One bounded operator preview. No retries, no additional provider search,
 * no persistence. Authentication and a durable per-workspace quota must be
 * checked by the route before this function is called. */
export async function fetchExactBzpDraft(selection:unknown,rawProfile:ExactBzpRecoveryProfile,fetcher:typeof fetch=fetch,now=new Date()){
 const profile=capWagrowiecScope(rawProfile);
 if(!profile.enabled||!profile.sources.includes("bzp")||!isWagrowiecCenter(profile)||!profile.updated_at||profile.radius_km<1||profile.radius_km>60)reject("Wymagany zapisany profil BZP Wągrowiec do 60 km.");
 const picked=exactBzpSelection(selection,now),signal=AbortSignal.timeout(24000);
 const original=await fetchExactBzpNotice(picked.original,"ContractNotice",fetcher,now,signal);
 // Reject a wrong explicit parcel before querying any amendments or ULDK.
 if(picked.parcelId)exactParcelCandidate(original,picked.parcelId);
 const changes:BzpRecoveryInput[]=[];
 for(const c of picked.changes){
  signal.throwIfAborted();changes.push(await fetchExactBzpNotice(c,"NoticeUpdateNotice",fetcher,now,signal));
 }
 // Verify the exact chronology before using the optional location provider.
 reviewBzpRecovery(original,changes,now);
 const parcel=picked.parcelId?await fetchExactParcelEvidence(original,picked.parcelId,fetcher,signal):null;
 return prepareExactBzpDraft(original,changes,profile,parcel,now);
}
