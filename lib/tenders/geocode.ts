/**
 * GUGiK UUG (PRG/TERYT): https://services.gugik.gov.pl/uug/opis.html
 * Read-only exact locality lookup. No buyer addresses, arbitrary URLs, or
 * nearest-match guessing. WGS84 x=longitude/y=latitude verified against UUG.
 * Returned points represent localities, not actual construction locations.
 */
import {addressKey,type AddressQuery} from "./worksite-address";
import type { LocationReviewStatus } from "./worksite";
const UUG = "https://services.gugik.gov.pl/uug/";
const fold = (value: string) => value.trim().toLowerCase().replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"");
const object = (value: unknown): Record<string,unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : undefined;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const namePattern = /^[\p{L}][\p{L} -]{1,79}$/u;
type Qualifier = { field: "county" | "commune" | "voivodeship"; value: string };
export function parseLocalityQuery(value:string) {
  const [name,...parts]=value.split(",").map(x=>x.trim());
  if(!namePattern.test(name)||/\b(?:i|oraz|lub|okolice|teren|miejscowosc)\b/.test(fold(name))||/^(?:ul|ulica|al|aleja|pl|plac|os|osiedle|dz|dzialka|gm|woj|nr|adres|obreb|obiekt|m)$/u.test(fold(name)))return null;
  const qualifiers:Qualifier[]=[];
  for(const part of parts){
    const match=/^(powiat|gmina|woj(?:ewództwo)?\.?)\s+(.+)$/iu.exec(part);
    if(!match||!namePattern.test(match[2]))return null;
    const field=fold(match[1])==="powiat"?"county":fold(match[1])==="gmina"?"commune":"voivodeship";
    if(qualifiers.some(q=>q.field===field))return null;
    qualifiers.push({field,value:fold(match[2])});
  }
  return {name,qualifiers};
}
export function parseUugLocality(response:unknown, query:NonNullable<ReturnType<typeof parseLocalityQuery>>) {
  const root=object(response), entries=object(root?.results);
  if(!entries||root?.type!=="city"||!Number.isInteger(root["found objects"])||root["found objects"]!==Object.keys(entries).length)return null;
  const candidates=Object.values(entries).map(object).filter((row):row is Record<string,unknown>=>!!row)
    .filter(row=>fold(text(row.city))===fold(query.name)&&text(row.accuracy)==="1"&&
      /^\d{7}$/.test(text(row.simc))&&query.qualifiers.every(q=>fold(text(row[q.field]))===q.value));
  if(candidates.length!==1)return null;
  const row=candidates[0];
  const longitude=Number(text(row.x)), latitude=Number(text(row.y));
  // Poland bounds also reject projected CRS values and accidental axis swaps.
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<49||latitude>55||longitude<14||longitude>25)return null;
  return {work_location:[text(row.city),text(row.county)&&"powiat "+text(row.county),text(row.voivodeship)&&"woj. "+text(row.voivodeship)].filter(Boolean).join(", "),
    latitude,longitude,location_accuracy_km:5,location_registry:"GUGiK UUG / TERYT"};
}
/** The address query is derived from public official works information only.
 * Strictly reject all truncated, fuzzy, multiple or non-TERYT results.
 * An exact matching address can qualify the city homonym, but the returned
 * SIMC must be a prevalidated PRNG candidate from the official source.
 */
export function validAddressQuery(value:unknown):value is AddressQuery{
 const q=object(value); if(!q||Object.keys(q).length!==5||!namePattern.test(text(q.city))||!/^\d{1,4}[A-Z]?$/i.test(text(q.number)))return false;
 if(!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .'’\-]{1,100}$/u.test(text(q.street)))return false;
 if(!Array.isArray(q.simcs)||q.simcs.length<1||q.simcs.length>30||!q.simcs.every(x=>typeof x==="string"&&/^\d{7}$/.test(x))||new Set(q.simcs).size!==q.simcs.length)return false;
 return ["tytuł ogłoszenia","opis przedmiotu zamówienia","miejsce wskazane w ogłoszeniu"].includes(text(q.source));
}
const addressFold=(s:string)=>fold(s).replace(/[.’']/g,"").replace(/[-–—]/g," ").replace(/\s+/g," ").trim();
const exactOne=(v:unknown)=>v===1||v==="1";
export function parseUugAddress(response:unknown,query:AddressQuery){
 if(!validAddressQuery(query))return null;
 const root=object(response),entries=object(root?.results);
 const returned=Number(root?.["returned objects"]),found=Number(root?.["found objects"]),max=Number(root?.["max results limit"]??15);
 if(!root||root.type!=="address"||!entries||!exactOne(root["only exact numbers"])||!Number.isInteger(returned)||returned<1||returned>15||!Number.isInteger(found)||found<returned||!Number.isInteger(max)||max<returned||found>max||Object.keys(entries).length!==returned)return null;
 const rows=Object.values(entries).map(object);if(rows.some(r=>!r))return null;
 const requestedStreet=addressFold(query.street),requestedCity=addressFold(query.city);
 // A Polish adjective used in an address in a sentence is genitive.
 // Accept only this deterministic ending and an optional literal street
 // prefix, not a fuzzy match or an arbitrary different street name.
 const nominative=requestedStreet.replace(/(?:owej|skiej|ckiej|kiej|nej)$/u,ending=>({owej:"owa",skiej:"ska",ckiej:"cka",kiej:"ka",nej:"na"}[ending]??ending));
 const inflected=nominative!==requestedStreet&&requestedStreet.length>=7&&query.simcs.length===1;
 const streetName=(r:Record<string,unknown>)=>addressFold(text(r.street)).replace(/^(?:ulica|ul) /u,"");
 const isInflectedMatch=(r:Record<string,unknown>)=>inflected&&streetName(r)===nominative;
 const positive=(v:unknown)=>["number","string"].includes(typeof v)&&Number.isFinite(Number(v))&&Number(v)>0&&Number(v)<=1;
 const matchesCityNumber=(r:Record<string,unknown>)=>addressFold(text(r.city))===requestedCity&&text(r.number).toUpperCase()===query.number.toUpperCase();
 let row:Record<string,unknown>|null;
 if(returned===1){
   row=rows[0]??null;if(!row)return null;
   const actualStreet=addressFold(text(row.street));
   const exactStreet=actualStreet===requestedStreet||(requestedStreet.length>=5&&actualStreet.endsWith(" "+requestedStreet));
   if(!matchesCityNumber(row)||!exactOne(row.city_accuracy)||!(exactStreet&&exactOne(row.street_part_accuracy)||isInflectedMatch(row)&&positive(row.street_part_accuracy)))return null;
 }else{
   // In a complete returned batch the same numeric address on a fuzzy
   // street may coexist with a fully accurate row (e.g. Gniezno Chrobrego
   // versus Śmiałego). Count exact city/street/number matches nationwide
   // BEFORE filtering SIMC: two genuine namesakes are not a single address.
   const exactRows=rows.filter((r):r is Record<string,unknown>=>!!r&&matchesCityNumber(r)&&(addressFold(text(r.street))===requestedStreet||isInflectedMatch(r)));
   if(exactRows.length!==1)return null;
   row=exactRows[0];
   if(!exactOne(row.city_accuracy)||!(exactOne(row.accuracy)&&exactOne(row.street_part_accuracy)&&exactOne(row.street_accuracy)||isInflectedMatch(row)&&positive(row.street_accuracy)&&positive(row.street_part_accuracy)))return null;
 }
 if(!query.simcs.includes(text(row.simc)))return null;
 if(typeof row.street_accuracy!=="string"&&typeof row.street_accuracy!=="number")return null;
 const streetAccuracy=Number(row.street_accuracy);if(!Number.isFinite(streetAccuracy)||streetAccuracy<=0||streetAccuracy>1)return null;
 const longitude=Number(text(row.x)),latitude=Number(text(row.y));
 if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<49||latitude>55||longitude<14||longitude>25)return null;
 return {work_location:[text(row.city),text(row.street)+" "+text(row.number)].join(", "),latitude,longitude,location_accuracy_km:0.1,
  location_registry:"GUGiK UUG / PRG; SIMC "+text(row.simc),
  location_review_status:"located" as const,location_review_reason:"Zweryfikowano pełny adres z ogłoszenia w państwowym rejestrze PRG. Punkt adresowy (bufor 100 m), nie granice robót.",
  location_review_source:query.source+" + GUGiK UUG / PRG, SIMC "+text(row.simc)};
}
type GeographicNotice = { location_review_status?:LocationReviewStatus;location_review_reason?:string;location_review_source?:string;location_review_candidates?:number;work_location?:string; latitude?:number; longitude?:number; location_accuracy_km?:number; location_registry?:string; locality_query?:string; address_query?:AddressQuery; address_attempted?:boolean;locality_attempted?:boolean;location_lookup_deferred?:boolean;address_resolution?:"matched"|"rejected"|"provider_error"|"not_needed"; is_update?:boolean };
export async function enrichLocalities<T extends GeographicNotice>(notices:T[], fetchImpl:typeof fetch=fetch, limit=20, priority:(notice:T)=>number=()=>0,addressLimit=5) {
  limit=Math.max(0,Math.min(20,Math.floor(limit)));
  const addressGroups=new Map<string,T[]>();
  for(const n of notices){
   if(n.is_update||n.address_attempted||n.location_review_source?.startsWith("ręczna ")||!validAddressQuery(n.address_query)||["multi_site","area"].includes(n.location_review_status??"")||n.location_accuracy_km===0.1)continue;
   // For known approximate points only refine local/borderline worksites.
   if(n.latitude!==undefined&&priority(n)<50){n.address_resolution="not_needed";continue;}
   const key=addressKey(n.address_query),group=addressGroups.get(key);
   if(group)group.push(n);else addressGroups.set(key,[n]);
  }
  const eligibleAddress=[...addressGroups.values()].sort((a,b)=>Math.max(...b.map(priority))-Math.max(...a.map(priority)));
  const addressQueue=eligibleAddress.slice(0,Math.min(limit,Math.max(0,Math.min(5,addressLimit))));
  const overall=AbortSignal.timeout(8500);
  let stop=false, attempted=0, matched=0, unavailable=0,ambiguous=0,unmatched=0,addressAttempted=0,addressMatched=0,addressRejected=0;
  async function get(query:string){
   const url=new URL(UUG);
   url.search=new URLSearchParams({request:"GetAddress",address:query,accuracy:"1",srid:"4326"}).toString();
   const signal=AbortSignal.any([overall,AbortSignal.timeout(3000)]);
   const response=await fetchImpl(url,{headers:{Accept:"application/json","User-Agent":"TenderLoop/1.2 (Project Octopus)"},cache:"no-store",redirect:"error",signal});
   if(!response.ok){if([403,429].includes(response.status))stop=true;try{await response.body?.cancel()}catch{/* no retry */}throw new Error("GUGiK unavailable");}
   const body=await response.text();if(body.length>200000)throw new Error("response too large");return JSON.parse(body);
  }
  async function addressWorker(){
   while(addressQueue.length&&!stop&&!overall.aborted&&attempted<limit){
    const group=addressQueue.shift()!,query=group[0].address_query!;
    attempted++;addressAttempted++;
    for(const n of group){n.address_attempted=true;n.location_lookup_deferred=false;}
    try{
     const data=await get([query.city,query.street+" "+query.number].join(", "));
     const point=parseUugAddress(data,query);
     if(point){for(const n of group)Object.assign(n,point,{address_resolution:"matched"});matched+=group.length;addressMatched+=group.length;}
     else {addressRejected+=group.length;
      for(const n of group){n.address_resolution="rejected";if(n.latitude===undefined)Object.assign(n,{location_review_status:"ambiguous",location_review_reason:"Nie potwierdzono jednoznacznego, ścisłego adresu robót w PRG. Nie wyznaczono sztucznej pinezki."});else n.location_review_reason=(n.location_review_reason??"")+" Dokładny adres nie został potwierdzony; zachowano punkt przybliżony.";}
     }
    }catch{unavailable++;for(const n of group){n.address_resolution="provider_error";if(n.latitude===undefined)Object.assign(n,{location_review_status:"provider_error",location_review_reason:"Rejestr adresów chwilowo niedostępny; powtórzenie po przerwie."});else n.location_review_reason=(n.location_review_reason??"")+" Rejestr adresów chwilowo niedostępny; zachowano punkt przybliżony.";}}
   }
  }
  await Promise.all([addressWorker(),addressWorker()]);
  for(const group of eligibleAddress)for(const n of group)if(!n.address_attempted)n.location_lookup_deferred=true;
  const groups=new Map<string,T[]>();
  for(const notice of notices){
    // Full address verification takes precedence; an unverified address
    // must not degrade into an unqualified city guess.
    if(notice.is_update||notice.latitude!==undefined||notice.address_query||!notice.locality_query||!parseLocalityQuery(notice.locality_query)||(notice.location_review_status&&notice.location_review_status!=="pending"))continue;
    const key=fold(notice.locality_query);
    const group=groups.get(key);
    if(group)group.push(notice);else groups.set(key,[notice]);
  }
  const queue=[...groups.values()].sort((a,b)=>Math.max(...b.map(priority))-Math.max(...a.map(priority))).slice(0,Math.max(0,limit-attempted));
  const attemptedGroups=new Set<T[]>();
  const fail=(group:T[])=>{unavailable++;for(const row of group)Object.assign(row,{location_review_status:"provider_error",location_review_reason:"Usługa rejestru miejscowości chwilowo niedostępna. Ponowna ograniczona próba po przerwie."});};
  async function worker(){
    while(queue.length&&!stop&&!overall.aborted&&attempted<limit){
      const group=queue.shift()!,query=parseLocalityQuery(group[0].locality_query!)!;
      attempted++;attemptedGroups.add(group);
      for(const row of group){row.locality_attempted=true;row.location_lookup_deferred=false;}
      try{
        const parsed=await get(query.name),resolved=parseUugLocality(parsed,query);
        if(resolved){for(const row of group)Object.assign(row,resolved,{location_review_status:"located",location_review_reason:"Urzędowy punkt miejscowości z GUGiK UUG; przybliżona lokalizacja robót (5 km).",location_review_source:[row.location_review_source,"GUGiK UUG / TERYT"].filter(Boolean).join(" + ")});matched+=group.length;}
        else{
          const root=object(parsed),count=root?.["found objects"];
          if(typeof count!=="number"||!Number.isInteger(count)||count<0){fail(group);continue;}
          const multiple=count>1;
          for(const row of group)Object.assign(row,{location_review_status:multiple?"ambiguous":"missing",location_review_reason:multiple?"Rejestr wskazuje kilka miejscowości o tej nazwie; potrzebny oficjalny powiat/gmina lub adres.":"Brak ścisłego dopasowania w rejestrze dla nazwy i kwalifikatorów. Sprawdź oficjalny adres robót.",location_review_candidates:count});
          if(multiple)ambiguous+=group.length;else unmatched+=group.length;
        }
      }catch{fail(group);}
    }
  }
  await Promise.all([worker(),worker()]);
  for(const group of groups.values())if(!attemptedGroups.has(group))for(const row of group)Object.assign(row,{location_lookup_deferred:true,location_review_status:"pending",location_review_reason:"Oczekuje na kolejkę rejestru miejscowości; nie wykonano próby odczytu."});
  const addressCandidates=addressLimit>0?addressGroups.size:0;
  return {lookupCandidates:groups.size+addressCandidates,attempted,matched,unavailable,ambiguous,unmatched,deferred:groups.size+addressCandidates-attempted,addressAttempted,addressMatched,addressRejected,blocked:stop};
}
