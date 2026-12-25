/** BK2021 manual selected-record intake. No fetch, scraping, provider API or
 * claim of publisher authentication. User attestation and public provenance. */
import {createHash} from "node:crypto";
import {extractWorksite} from "./worksite";
import {warsawTime} from "./scanner";
import {distanceKm,tenderScanDistance,warsawSlot} from "./policy";
import {capWagrowiecScope} from "./wagrowiec-source-scope";
import {classifyTenderIndustries,type Industry} from "./industries";
const HOST="bazakonkurencyjnosci.funduszeeuropejskie.gov.pl";
export const BK_HOME="https://"+HOST+"/";
export const BK_ATTRIBUTION="Baza Konkurencyjności Funduszy Europejskich – Ministerstwo Funduszy i Polityki Regionalnej";
export function canonicalBk(value:unknown){
 if(typeof value!=="string"||value.length>240)return null;
 const match=/^https:\/\/bazakonkurencyjnosci\.funduszeeuropejskie\.gov\.pl\/ogloszenia\/([1-9]\d{0,11})\/?$/.exec(value.trim());
 return match?{id:match[1],url:BK_HOME+"ogloszenia/"+match[1]}:null;
}
export type ManualNoticeScope={center_lat:number;center_lon:number;radius_km:number;industries:Industry[];keywords?:string[]};
function field(input:unknown,max:number,name:string){if(typeof input!=="string"||!input.trim()||input.trim().length>max||/[\u0000-\u001f\u007f]/u.test(input))throw Error("Nieprawidłowe pole: "+name+".");return input.trim();}
export function reviewSelectedNotice(input:unknown,scope:ManualNoticeScope,source:{id:string;url:string},attribution:string,now=new Date()){
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Wymagany jeden rekord.");
 const d=input as Record<string,unknown>;
 if(d.confirmSource!==true)throw Error("Potwierdź aktualną, opublikowaną kartę oraz rzeczywiste, pojedyncze miejsce robót.");
 const title=field(d.title,350,"tytuł"),buyer=field(d.buyer,250,"zamawiający"),reference=field(d.reference,250,"numer ogłoszenia"),place=field(d.place,150,"miejsce robót"),evidence=field(d.evidence,900,"cytat z opisu miejsca i terminu");
 const time=field(d.deadline,16,"termin");
 const m=/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(time);
 const deadline=m&&warsawTime(m[1],m[2]);
 if(!deadline||Date.parse(deadline)<=now.valueOf())throw Error("Termin ofert musi być prawidłowy i przyszły (Europe/Warsaw).");
 // Explicit place only: the title and buyer must never resolve the worksite.
 if(!/^[\p{L}][\p{L} .–-]{1,70}(?:, powiat [\p{L}][\p{L}–-]{1,55})?(?:, województwo [\p{L}][\p{L}–-]{1,55})?$/u.test(place))throw Error("Podaj jedną miejscowość, opcjonalnie powiat i województwo, bez listy miejsc.");
 const location=extractWorksite({title:"",officialPlaces:[place]});
 const capped=capWagrowiecScope(scope);
 const lat=location.latitude,lon=location.longitude,accuracy=location.location_accuracy_km;
 if(location.location_review_status!=="located"||location.worksite_set||typeof lat!=="number"||typeof lon!=="number"||typeof accuracy!=="number")
  throw Error("Miejsce robót nie jest jednoznaczne. Podaj jedną miejscowość i powiat/województwo z ogłoszenia.");
 const distance=distanceKm(capped.center_lat,capped.center_lon,lat,lon);
 if(tenderScanDistance(distance,capped.radius_km,accuracy)!=="inside")throw Error("Miejsce robót poza zapisanym promieniem lub na jego granicy; nie dodano jako lokalne.");
 const industries=classifyTenderIndustries({title}).filter(i=>capped.industries.includes(i));
 if(!industries.length)throw Error("Nie potwierdzono branży zgodnej z zapisanym profilem skanera.");
 const obtainedOn=warsawSlot(now).date;
 const normalized={source,title,buyer,reference,place,evidence,deadline,obtainedOn,location:{name:location.work_location??place,lat,lon,accuracy,distance,registry:location.location_registry??null},industries,scope:{center_lat:capped.center_lat,center_lon:capped.center_lon,radius_km:capped.radius_km}};
 const digest=createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
 return {...normalized,digest,attribution,mode:"manual_user_reviewed" as const};
}
export function reviewBkNotice(input:unknown,scope:ManualNoticeScope,now=new Date()){
 const source=canonicalBk(input&&typeof input==="object"&&!Array.isArray(input)?(input as Record<string,unknown>).url:null);
 if(!source)throw Error("Wklej bezpośredni adres HTTPS ogłoszenia BK2021 (bez parametrów).");
 return reviewSelectedNotice(input,scope,source,BK_ATTRIBUTION,now);
}
export function bkCaseFields(r:ReturnType<typeof reviewBkNotice>){
 return {title:r.title,buyer:r.buyer,reference:r.reference,source:"manual",external_id:"bk:"+r.source.id,source_url:r.source.url,procedure_url:r.source.url,status:"new",offer_deadline:r.deadline,
 work_location:r.location.name,latitude:r.location.lat,longitude:r.location.lon,location_accuracy_km:r.location.accuracy,distance_km:r.location.distance,location_review_status:"located",
 location_review_source:"ręczna weryfikacja użytkownika + lokalny rejestr miejscowości",location_review_reason:"Pojedyncze miejsce z karty BK wskazane przez użytkownika; reprezentatywny punkt miejscowości, nie dokładny adres.",
 notes:[BK_ATTRIBUTION,"Pozyskano: "+r.obtainedOn+" (ręczne przepisanie i przetworzenie danych; brak automatycznego odczytu).","Identyfikator BK: "+r.source.id,"Oficjalna karta: "+r.source.url,"Miejsce robót (wg użytkownika): "+r.place,"Dowód (według użytkownika): "+r.evidence,"Przegląd: "+r.digest,"Nie potwierdzono automatycznie statusu, aktualizacji ani kompletności dokumentów."].join("\n")};
}
