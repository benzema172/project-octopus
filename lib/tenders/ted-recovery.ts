import {createHash} from "node:crypto";
import {canonicalPublicationId,parseNotice,type TedXmlCandidate} from "../../scripts/tenders/ted-archive.mjs";
import {capWagrowiecScope,isWagrowiecCenter} from "./wagrowiec-source-scope";
import {extractWorksite} from "./worksite";
import {distanceKm,tenderScanDistance} from "./policy";
import {matchesTenderIndustry,classifyTenderIndustries} from "./industries";
import {positivePln} from "./value";
import {tedValuePatch} from "./ted-value";
import type {ScanSettings} from "./run-scan";
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const MAX_TED_RECOVERY_XML=2_000_000;
export class TedRecoveryError extends Error{}
const official=(id:string)=>"https://ted.europa.eu/pl/notice/"+id+"/xml";
const card=(id:string)=>"https://ted.europa.eu/pl/notice/-/detail/"+id;
export function recoveryId(v:unknown){const id=canonicalPublicationId(v);if(!id)throw new TedRecoveryError("Podaj numer publikacji TED w formacie 123456-2026.");return id;}
export function publicationInstant(day:string){
 // Match production scanner's civil publication date at Warsaw midnight.
 for(const offset of ["+01:00","+02:00"]){
  const d=new Date(day+"T00:00:00"+offset);
  if(!Number.isFinite(d.valueOf()))continue;
  const z=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d);
  const fields=Object.fromEntries(z.map(p=>[p.type,p.value]));
  if(fields.year+"-"+fields.month+"-"+fields.day===day&&fields.hour==="00"&&fields.minute==="00")return d.toISOString();
 }
 throw new TedRecoveryError("Nieprawidłowa data publikacji.");
}
export type RecoveryXml={candidate:TedXmlCandidate;sha256:string;sourceUrl:string};
export function parseRecoveryXml(bytes:Buffer,id:string):RecoveryXml{
 if(!bytes.length||bytes.length>MAX_TED_RECOVERY_XML)throw new TedRecoveryError("Nieprawidłowy rozmiar XML (maks. 2 MB).");
 let c:TedXmlCandidate|null;try{c=parseNotice(bytes,{id:recoveryId(id),nuts:[]}).candidate;}catch{throw new TedRecoveryError("Nie potwierdzono poprawnej struktury i numeru ogłoszenia TED.");}
 if(!c||!c.procedure||!UUID.test(c.procedure)||!c.buyer||c.buyer.length>250||!c.title||c.title.length>350)throw new TedRecoveryError("Brak jednoznacznego oryginału lub zmiany, identyfikatora procedury albo zamawiającego.");
 return {candidate:c,sha256:createHash("sha256").update(bytes).digest("hex"),sourceUrl:official(c.id)};
}
export async function fetchRecoveryXml(id:string,fetcher:typeof fetch=fetch):Promise<RecoveryXml>{
 const canonical=recoveryId(id),url=official(canonical),signal=AbortSignal.timeout(10000);
 const response=await fetcher(url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{Accept:"application/xml,text/xml"},signal});
 const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase(),length=response.headers.get("content-length");
 if(!response.ok||response.redirected||response.url&&response.url!==url||!["application/xml","text/xml"].includes(mime??"")||!response.body||(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_TED_RECOVERY_XML))){
  await response.body?.cancel();throw new TedRecoveryError("Oficjalny XML niedostępny, niepoprawny typ lub przekroczony limit. Nie ponawiam pobrania.");
 }
 const reader=response.body.getReader(),parts:Uint8Array[]=[];let total=0;
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_TED_RECOVERY_XML){await reader.cancel();throw new TedRecoveryError("Przekroczono limit 2 MB.");}parts.push(value);}}finally{reader.releaseLock();}
 return parseRecoveryXml(Buffer.concat(parts,total),canonical);
}
export type RecoverySettings=ScanSettings&{updated_at:string};
function located(c:TedXmlCandidate,profile:RecoverySettings){
 // A regional code or an organization address is never enough. Require the
 // actual performance fields to be complete and a single verified registry point.
 if(!c.officialPlacesComplete||!c.performanceNuts.length||!c.cityProc.length&&!c.cityLots.length)throw new TedRecoveryError("Brak kompletnych miejsc robót. Zweryfikuj dokumentację ręcznie.");
 const geo=extractWorksite({title:c.title,scope:c.description,officialPlaces:[...new Set([...c.cityProc,...c.cityLots])],officialPlacesComplete:c.officialPlacesComplete,worksiteNuts:c.performanceNuts});
 if(geo.location_review_status!=="located"||geo.worksite_set||geo.latitude===undefined||geo.longitude===undefined||geo.location_accuracy_km===undefined||!geo.location_registry||!geo.work_location)throw new TedRecoveryError("Nie potwierdzono pojedynczego miejsca robót.");
 const distance=distanceKm(profile.center_lat,profile.center_lon,geo.latitude,geo.longitude);
 if(tenderScanDistance(distance,profile.radius_km,geo.location_accuracy_km)!=="inside")throw new TedRecoveryError("Miejsce robót nie jest pewnie w zapisanym promieniu.");
 if(!matchesTenderIndustry({title:c.title,cpv:c.cpv},profile.industries,profile.keywords))throw new TedRecoveryError("Zakres nie odpowiada zapisanym branżom.");
 return {geo,distance};
}
export function prepareTedRecovery(original:RecoveryXml,change:RecoveryXml|null,rawProfile:RecoverySettings,now:Date){
 const p=capWagrowiecScope(rawProfile),o=original.candidate,c=change?.candidate??null;
 if(!p.enabled||!p.sources.includes("ted")||!isWagrowiecCenter(p)||!p.updated_at||p.radius_km<1||p.radius_km>60)throw new TedRecoveryError("Wymagany zapisany profil TED Wągrowiec do 60 km.");
 if(o.form!=="competition"||o.prior!==null||!o.procedure)throw new TedRecoveryError("Pierwszy numer musi być oryginalnym ogłoszeniem, nie zmianą.");
 const {geo,distance}=located(o,p),published=publicationInstant(o.publicationDate);
 if(Date.parse(published)>now.valueOf())throw new TedRecoveryError("Publikacja przyszła.");
 if(c){
  if(c.form!=="change"||c.prior!==o.id||c.procedure!==o.procedure||c.id===o.id||c.buyer!==o.buyer)throw new TedRecoveryError("Zmiana nie wskazuje dokładnie oryginału i tej samej procedury.");
  const later=located(c,p);
  if(later.geo.location_registry!==geo.location_registry||later.geo.work_location!==geo.work_location)throw new TedRecoveryError("Zmiana miejsca robót wymaga odrębnej weryfikacji.");
  if(Date.parse(publicationInstant(c.publicationDate))<=Date.parse(published)||Date.parse(publicationInstant(c.publicationDate))>now.valueOf())throw new TedRecoveryError("Niepotwierdzona kolejność publikacji.");
 }
 if(o.lotDeadlineConflict||!o.deadline||c&&(c.lotDeadlineConflict||!c.deadline))throw new TedRecoveryError("Brak jednoznacznego terminu wszystkich części.");
 const finalDue=c?.deadline??o.deadline;if(Date.parse(finalDue)<=now.valueOf())throw new TedRecoveryError("Termin składania ofert już upłynął.");
 const origUrl=card(o.id),value=positivePln(o.estimatedValuePln),valuePatch=tedValuePatch(value,origUrl,now);
 // If estimate changed, do not claim the original is current. No automatic
 // budget, document or participation decision is inferred from this preview.
 const effectiveValue=c&&positivePln(c.estimatedValuePln)!==value?null:valuePatch;
 const revision=c?{id:c.id,prior:o.id,published_at:publicationInstant(c.publicationDate),deadline:c.deadline,source_url:card(c.id),title:c.title,sha256:change!.sha256,gazette:c.gazette}:null;
 const data={external_id:o.id,reference:o.procedure,title:o.title,buyer:o.buyer,source_url:origUrl,published_at:published,offer_deadline:o.deadline,
   work_location:geo.work_location!,latitude:geo.latitude!,longitude:geo.longitude!,location_accuracy_km:geo.location_accuracy_km!,distance_km:distance,
   location_registry:geo.location_registry!,location_review_source:geo.location_review_source??geo.location_registry!,location_review_reason:geo.location_review_reason,
   location_review_address:geo.address_query??null,value_pln:effectiveValue?.value_pln??null,original_sha256:original.sha256,original_gazette:o.gazette,revision};
 const digest=createHash("sha256").update(JSON.stringify({data,profile:p.updated_at})).digest("hex");
 return {original:o,change:c,sourceUrl:origUrl,changeUrl:revision?.source_url??null,worksite:geo.work_location,distanceKm:distance,accuracyKm:geo.location_accuracy_km,industries:classifyTenderIndustries(o),deadline:finalDue,estimatedValue:effectiveValue?.value_pln??null,originalSha256:original.sha256,changeSha256:change?.sha256??null,digest,settingsVersion:p.updated_at,data};
}
