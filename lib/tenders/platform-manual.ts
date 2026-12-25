/** Manual public-card adapters. No automated fetch, login, APIs or crawler.
 * Official references describe provider access, not an authorization to scrape. */
import {reviewSelectedNotice,type ManualNoticeScope} from "./bk-manual";
import {PLATFORM_MANUAL_SOURCES,type PlatformManualSource} from "./platform-manual-sources";
const guid="[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
export function canonicalPlatformCard(raw:unknown){
 if(typeof raw!=="string"||raw.length>500)return null;
 const s=raw.trim(),one=/^https:\/\/oneplace\.marketplanet\.pl\/(?:pl\/|en\/)?zapytania-ofertowe-przetargi\/-\/rfp\/view\/([1-9]\d{0,14})\/([a-z0-9][a-z0-9-]{0,249})\/?$/.exec(s);
 if(one)return {provider:"oneplace" as const,id:one[1],url:s.replace(/\/$/,"")};
 const pro=new RegExp("^https://e-propublico\\.pl/Ogloszenia/Details/("+guid+")/?$","i").exec(s);
 if(pro)return {provider:"propublico" as const,id:pro[1].toLowerCase(),url:"https://e-propublico.pl/Ogloszenia/Details/"+pro[1].toLowerCase()};
 return null;
}
export function platformIdentityPatterns(provider:PlatformManualSource,id:string){
 if(provider==="oneplace"&&/^[1-9]\d{0,14}$/.test(id))return ["","pl/","en/"].map(l=>"https://oneplace.marketplanet.pl/"+l+"zapytania-ofertowe-przetargi/-/rfp/view/"+id+"/%");
 if(provider==="propublico"&&new RegExp("^"+guid+"$","i").test(id)){const u="https://e-propublico.pl/Ogloszenia/Details/"+id.toLowerCase();return [u,u+"/"];}
 return [];
}
export function reviewPlatformNotice(input:unknown,scope:ManualNoticeScope,now=new Date()){
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Wymagane jedno ogłoszenie.");
 const d=input as Record<string,unknown>,source=canonicalPlatformCard(d.url);
 if(!source||d.provider!==source.provider)throw Error("Wybierz platformę i wklej jej bezpośrednią publiczną kartę HTTPS bez parametrów.");
 if(d.confirmSource!==true)throw Error("Potwierdź aktualną, publiczną kartę i uprawnienie do ręcznego przepisania minimalnych danych.");
 // The canonical provider identity, not a marketing slug, forms the external key.
 return {...reviewSelectedNotice(input,scope,{id:source.provider+":"+source.id,url:source.url},PLATFORM_MANUAL_SOURCES[source.provider].label,now),provider:source.provider,platformId:source.id};
}
export function platformCaseFields(r:ReturnType<typeof reviewPlatformNotice>){
 return {title:r.title,buyer:r.buyer,reference:r.reference,source:"manual",external_id:r.source.id,source_url:r.source.url,procedure_url:r.source.url,status:"new",offer_deadline:r.deadline,
 work_location:r.location.name,latitude:r.location.lat,longitude:r.location.lon,location_accuracy_km:r.location.accuracy,distance_km:r.location.distance,location_review_status:"located",
 location_review_source:"ręczne sprawdzenie użytkownika + lokalny rejestr miejscowości",location_review_reason:"Pojedyncze rzeczywiste miejsce robót z publicznej karty, reprezentatywny punkt miejscowości.",
 notes:[r.attribution,"Pozyskano: "+r.obtainedOn+" (ręczny zapis minimalnych danych przez użytkownika, nie skan).","Identyfikator platformy: "+r.platformId,"Publiczna karta: "+r.source.url,"Miejsce robót: "+r.place,"Dowód (według użytkownika): "+r.evidence,"Przegląd: "+r.digest,"Nie potwierdzono automatycznie statusu, aktualizacji ani kompletności dokumentów."].join("\n")};
}
