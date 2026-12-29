import {BZP_PROVINCES,isBzpProvince} from './bzp-regions';
import {foldPlace,lookupRegistry,uniqueCommuneQualifiers,PRNG_METADATA} from './prng-registry';
import {makeWorksiteSet,type WorksitePoint} from './worksite-set';
import {extractWorksite,type WorksiteEvidence} from './worksite';
import {parseWorksiteStatements} from './worksite-statements';

type BuyerContext={name:string;city:string;province?:string};
const normalize=(s:string)=>foldPlace(s).replace(/[.,:;()]/g,' ').replace(/\s+/gu,' ').trim();
const samePlace=(value:string|undefined,simc:string)=>!!value&&lookupRegistry(value).all.some(r=>r[1]===simc);
const localityName=(value:string|undefined)=>value?.split(',')[0].trim()??'';
const sameAlias=(a:string,b:string)=>normalize(a)===normalize(b)||lookupRegistry(a).all.some(x=>lookupRegistry(b).all.some(y=>x[1]===y[1]));
const hasMunicipalScope=(s:string)=>/\b(?:gminn\p{L}*|miejsk\p{L}*|komunaln\p{L}*|powiatow\p{L}*)\b/u.test(foldPlace(s));
const distributed=(s:string)=>/\b(?:teren\p{L}*\s+zieleni|budynkach\s+(?:i\s+)?lokalach|poszczegolnych lokali|obiektach szpitala|wszystk\p{L}*\s+fili\p{L}*|obszarze\s+dzielnic)/u.test(foldPlace(s));
export const BZP_MUNICIPAL_AREA_SOURCE='obszar gminy w tytule i opisie przedmiotu zamówienia';
const authorityName=(s:string)=>/^(?:miasto i gmina|gmina miejska|gmina|miasto)\s+(.+)$/iu.exec(s.trim())?.[1]??'';
const localFacility=(s:string)=>/\b(?:boisk\p{L}*|klub\p{L}* sportow\p{L}*|plac\p{L}* zabaw|swietlic\p{L}*)\b/u.test(foldPlace(s));
const regexLiteral=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function namesMunicipality(s:string,commune:string){return new RegExp('(?:^| )(?:w gminie|na terenie gminy) '+regexLiteral(normalize(commune))+'(?: |$)','u').test(normalize(s));}
function branchNamesPlace(text:string,aliases:readonly string[]){const value=normalize(text);return aliases.some(a=>new RegExp('(?:^| )oddzial (?:w|we) '+a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?: |$)','u').test(value));}
/** Use actual named worksite in original scope/title, with independent
 * administrative corroboration. The buyer's city NEVER supplies a missing
 * worksite. Coordinates are a representative PRNG locality, not a street point. */
export function refineBzpNamedWorksite(title:string,scopeSections:readonly string[],explicitPlaces:readonly string[],base:WorksiteEvidence,buyer:BuyerContext,structuredSections:readonly string[]=scopeSections):WorksiteEvidence{
 if(explicitPlaces.length||base.worksite_set||!['ambiguous','pending','missing'].includes(base.location_review_status)||!scopeSections.length)return base;
 // Official description may contain a clear performance-place label even
 // when the dedicated BZP location field is empty. Require evidence in
 // every returned lot, and never replace a previously verified point.
 const named=structuredSections.map(section=>parseWorksiteStatements(section).rows.filter(r=>r.kind==='explicit'||r.kind==='area'));
 if(named.every(rows=>rows.length>0)){
  const values=named.flatMap(rows=>rows.map(r=>r.value));
  const broad=named.some(rows=>rows.some(r=>r.kind==='area'));
  if(broad)return {work_location:values.join(' · ').slice(0,250),location_review_status:'area',location_review_reason:'W oficjalnym opisie wskazano obszar robót, bez pełnego wykazu punktów wykonania.',location_review_source:'jawne miejsce robót w oficjalnym opisie przedmiotu zamówienia'};
  const refined=extractWorksite({title,scope:scopeSections.join('; '),officialPlaces:values});
  if(base.work_location&&refined.location_review_status==='located'&&refined.work_location&&!sameAlias(localityName(base.work_location),localityName(refined.work_location)))return {...base,location_review_reason:base.location_review_reason+' Jawny opis wskazuje inną miejscowość; wymaga rozstrzygnięcia rozbieżności.'};
  if(scopeSections.length>1&&refined.location_review_status==='located')return {work_location:refined.work_location,location_review_status:'area',location_review_reason:'Kilka części wskazuje tę samą miejscowość bez rozróżnienia wszystkich miejsc wykonania; bez jednej sztucznej pinezki.',location_review_source:'jawne miejsca robót w opisach części BZP'};
  if(['located','multi_site','area'].includes(refined.location_review_status))return {...refined,location_review_source:'jawne miejsce robót w oficjalnym opisie przedmiotu zamówienia'+(refined.location_registry?' + '+refined.location_registry:'')};
 }
 const commune=authorityName(buyer.name),province=isBzpProvince(buyer.province)?BZP_PROVINCES[buyer.province]:null;
 // A municipality named as the place of performance in BOTH title and official
 // scope is a real area, not evidence that the site is at the buyer's seat.
 // Use the national administrative path and leave it explicitly unpinned.
 const admin=commune?uniqueCommuneQualifiers(commune):null;
 if(base.location_review_status==='missing'&&!base.work_location&&scopeSections.length===1&&commune&&province&&admin&&normalize(admin.province!)===normalize(province)&&normalize(buyer.city)===normalize(commune)&&namesMunicipality(title,commune)&&namesMunicipality(scopeSections[0],commune)){
  const scopeSite=extractWorksite({title:'',scope:scopeSections[0]});
  if(!scopeSite.work_location||scopeSite.location_review_status==='area')return {work_location:'gmina '+admin.commune+', woj. '+province,location_review_status:'area',location_review_reason:'Tytuł i zakres zamówienia potwierdzają gminę wykonania robót; brak adresu obiektu. Nie przypisano punktu siedziby.',location_review_source:BZP_MUNICIPAL_AREA_SOURCE};
 }
 if(!base.work_location)return base;
 const name=localityName(base.work_location);if(!name)return base;
 const scopes=scopeSections.map(scope=>extractWorksite({title:'',scope}));
 const actual=title+' '+scopeSections.join(' '),normalizedName=normalize(name);
 // Use the national city table only after actual scope independently
 // repeats the named place; do not take organizationCity as a worksite.
 const cities=lookupRegistry(name,{city:true}).matching;
 if(cities.length===1){const city=cities[0],sameEvery=scopes.every(s=>samePlace(localityName(s.work_location),city[1]));
  const authorityCity=normalize(buyer.city)===normalize(city[0])&&isBzpProvince(buyer.province)&&normalize(BZP_PROVINCES[buyer.province])===normalize(city[3]);
  const branch=branchNamesPlace(title,city[8])&&scopeSections.every(s=>branchNamesPlace(s,city[8]))&&branchNamesPlace(buyer.name,city[8]);
  // A named street, urban facility or municipal property is corroboration
  // that the city (not a rural namesake) is meant. A bare name is not.
  const urban=/\bul\./u.test(foldPlace(actual))||/\b(?:ulic\p{L}*|osiedl\p{L}*|dzielnic\p{L}*|szpital\p{L}*|budyn\p{L}*|oddzial\p{L}*)\b/u.test(foldPlace(actual))||hasMunicipalScope(actual)||distributed(title)||scopeSections.some(s=>distributed(s.slice(0,350)));
  if(sameEvery&&((authorityCity&&urban)||branch)&&city[6]!==null&&city[7]!==null){
   if(scopeSections.length>1||distributed(title)||scopeSections.some(s=>distributed(s.slice(0,350))))return {work_location:city[0]+' – '+(scopeSections.length>1?scopeSections.length+' części':'obszar robót'),location_review_status:'area',location_review_reason:'Miejscowość wynika z opisu robót i zgodnego kontekstu administracyjnego. Zakres obejmuje wiele miejsc; brak pełnego wykazu adresów, bez sztucznej pojedynczej pinezki.',location_review_source:'opis przedmiotu zamówienia + GUGiK PRNG, SIMC '+city[1]};
   const refined=extractWorksite({title,scope:scopeSections.join('; '),officialPlaces:['miasto '+city[0]]});
   if(refined.location_review_status==='located')return {...refined,location_review_source:'tytuł i opis przedmiotu zamówienia + '+(branch?'wskazany oddział':'kontekst administracyjny')+' + GUGiK PRNG, SIMC '+city[1]};
  }
 }
 // An explicitly named municipal authority can refine a *named* locality
 // on a municipal asset, not the site of an arbitrary tender. Name and
 // province are qualifiers only; if the compact index cannot establish a
 // unique location, keep a qualified pending lookup rather than guess.
 const titleSite=localFacility(title)?extractWorksite({title}):null;
 const specificFacility=!!commune&&normalize(buyer.city)===normalize(commune)&&sameAlias(name,commune)&&!!titleSite?.work_location&&sameAlias(name,localityName(titleSite.work_location))&&localFacility(scopeSections[0]);
 if(scopeSections.length===1&&commune&&province&&(hasMunicipalScope(scopeSections[0])||specificFacility)&&scopes[0].work_location&&sameAlias(name,localityName(scopes[0].work_location))){
  // An explicit scope qualifier conflicting with the authority is stronger.
  const actualCommune=/\bgmina\s+([\p{Lu}][\p{L}-]*(?: [\p{Lu}][\p{L}-]*){0,2})(?=\s*[,.;)]|\s*$)/u.exec(scopeSections[0])?.[1];
  if(actualCommune&&normalize(actualCommune)!==normalize(commune))return base;
  const hit=lookupRegistry(name,{commune,province});
  if(hit.matching.length===1&&!hit.outsideCollision&&hit.matching[0][6]!==null&&hit.matching[0][7]!==null){const r=hit.matching[0];return {work_location:r[0],latitude:r[6]!,longitude:r[7]!,location_accuracy_km:r[2]==='miasto'?10:5,location_registry:`GUGiK PRNG ${PRNG_METADATA.exportDate}; SIMC ${r[1]}`,location_review_status:'located',location_review_reason:'Nazwana miejscowość robót, zgodny samorząd i zakres mienia/drogi komunalnej; urzędowy reprezentatywny punkt miejscowości.',location_review_source:'tytuł i opis przedmiotu zamówienia + gmina/powiat zamawiającego jako kwalifikator + GUGiK PRNG, SIMC '+r[1]};}
  if(hit.matching.length<=1&&normalizedName)return {...base,work_location:name,locality_query:[name,'gmina '+commune,'woj. '+province].join(', '),location_review_status:'pending',location_review_reason:'Nazwana miejscowość robót i kontekst gminy; potrzebny dokładny odczyt urzędowego rejestru miejscowości, nie adres siedziby.',location_review_source:'opis przedmiotu zamówienia – kwalifikator gminy'};
 }
 return base;
}
/** In a municipal building tender, each independently labelled parcel
 * can identify a discrete location, even when the heading says "on the
 * territory of the municipality". Names from original scope remain evidence
 * without a point if the bounded PRNG index cannot verify them. Never use
 * this for linear works, a missing lot, mixed municipalities or a bare HQ. */
const sameStreetLocality=(a:string,b:string)=>{
 if(sameAlias(a,b))return true;
 if(lookupRegistry(b).all.length)return false;
 // The nominative and cadastral locality agree. A suffix such as
 // "w Podolu Małym" need not be indexed as a complete inflected alias.
 // Accept only exact wordwise Polish e→u/ym forms, not fuzzy names.
 const left=normalize(a).split(" "),right=normalize(b).split(" ");
 return left.length===right.length&&left.every((word,i)=>word===right[i]||word.length>=4&&word.endsWith("e")&&["u","ym"].some(ending=>word.slice(0,-1)+ending===right[i]));
};
export function explicitMunicipalParcelLots(title:string,sections:readonly string[],declaredCount:number):WorksiteEvidence|null{
 if(sections.length<2||sections.length>16||declaredCount!==sections.length||
  !/\b(?:termomoderniz|remon|moderniz|przebudow|budow)[a-z]*\b/u.test(foldPlace(title))||
  !/\b(?:budyn|obiekt|swietlic|szkol|przedszkol)[a-z]*\b/u.test(foldPlace(title))||
  /\b(?:drog|odcink|sieci|kanalizacj|rurociag|chodnik|liniow)[a-z]*\b/u.test(foldPlace(title)))return null;
 const name="[\\p{Lu}][\\p{L}–-]*(?: [\\p{Lu}][\\p{L}–-]*){0,3}";
 const label=new RegExp("^Lokalizacja:\\s*miejscowość\\s+("+name+"),\\s*działka\\s+nr\\s+(\\d{1,6}(?:/\\d{1,6})?)\\s+obręb\\s+("+name+"),\\s*gmina\\s+("+name+")(?=,|\\.|$)","u");
 const lots:{locality:string;commune:string;parcel:string}[]=[];
 for(const raw of sections){
  const statements=raw.split(/\r?\n/u).map(x=>x.trim()).filter(x=>/^Lokalizacja\s*:/iu.test(x));
  if(statements.length!==1||statements[0].length>350)return null;
  const m=label.exec(statements[0]);
  if(!m||normalize(m[1])!==normalize(m[3]))return null;
  const suffix=statements[0].slice(m[0].length).trim();
  // Only an optional single street address may follow the commune.
  // Never drop an additional locality, parcel or multiple addresses.
  const street=/^,\s*ul\.\s+[\p{Lu}][\p{L}–-]*(?: [\p{Lu}][\p{L}–-]*){0,3}\s+\d{1,5}[A-Za-z]?(?:\/\d{1,4})?(?:\s+w\s+([\p{Lu}][\p{L}–-]*(?: [\p{Lu}][\p{L}–-]*){0,3}))?\.?$/u.exec(suffix);
  if(suffix&&suffix!=="."&&(!street||street[1]&&!sameStreetLocality(m[1],street[1])))return null;
  // A second explicit location label or another broad/linear statement
  // is not proof of exactly one parcel locality per lot.
  if(parseWorksiteStatements(raw).rows.some(row=>row.kind==="explicit"||row.kind==="area"))return null;
  lots.push({locality:m[1],parcel:m[2],commune:m[4]});
 }
 const admin=uniqueCommuneQualifiers(lots[0].commune);
 if(!admin||!admin.commune||!namesMunicipality(title,admin.commune)||
  lots.some(lot=>normalize(lot.commune)!==normalize(admin.commune!))||
  new Set(lots.map(lot=>normalize(lot.locality))).size!==lots.length)return null;
 const points:WorksitePoint[]=[],unresolved:string[]=[];
 for(const [index,lot] of lots.entries()){
  const exact=lookupRegistry(lot.locality,admin);
  const point=exact.matching.length===1&&!exact.outsideCollision?exact.matching[0]:null;
  if(point&&point[6]!==null&&point[7]!==null)points.push({label:point[0]+", pow. "+point[4],latitude:point[6],longitude:point[7],accuracy_km:point[2]==="miasto"?10:5,simc:point[1],registry:"GUGiK PRNG "+PRNG_METADATA.exportDate+"; SIMC "+point[1],source:"Część "+(index+1)+" – jawna lokalizacja działki "+lot.parcel+" w opisie BZP"});
  else unresolved.push(lot.locality+", gm. "+admin.commune);
 }
 if(new Set(points.map(p=>p.simc)).size!==points.length)return null;
 const set=makeWorksiteSet(points,unresolved,true);
 if(!set)return null;
 return {work_location:(lots.map(lot=>lot.locality).join(", ")+" (gm. "+admin.commune+")").slice(0,250),location_review_status:"multi_site",location_review_reason:"Wszystkie opisy części wskazują odrębne miejscowości i działki. Punkty rejestru (jeśli dostępne) są przybliżone; brak punktu nie oznacza braku nazwy miejsca robót.",location_review_source:"opisy poszczególnych części BZP",worksite_set:set};
}
/** Numbered municipal road lot headings are direct locality evidence,
 * unlike the office named in the later site-visit appointment instructions.
 * Keep geometry partial: even a resolved village is not a road alignment.
 * For a named locality not exactly indexed, preserve the original wording
 * and municipality context instead of guessing its inflection or coordinates. */
export function explicitMunicipalRoadLots(title:string,sections:readonly string[],declaredCount:number,buyer:BuyerContext):WorksiteEvidence|null{
 const commune=authorityName(buyer.name),province=isBzpProvince(buyer.province)?BZP_PROVINCES[buyer.province]:null;
 const admin=commune?uniqueCommuneQualifiers(commune):null;
 if(sections.length<2||sections.length>15||declaredCount!==sections.length||
  !/\b(?:budow|przebudow|remon)[a-z]*\s+drog[a-z]*\b/u.test(foldPlace(title))||
  !admin||!admin.commune||!province||normalize(admin.province!)!==normalize(province)||normalize(buyer.city)!==normalize(commune))return null;
 const heading=/^(?:\d{1,2}\)\s*)?Część\s+(\d{1,2})\s*[–—-]\s*(?:Budowa|Przebudowa|Remont)\s+drogi\s+(?:gminnej\s+)?nr\s+(\d{6}[A-Z](?:\s+i\s+\d{6}[A-Z])?)\s+w\s+([\p{Lu}][\p{L}–-]*(?: [\p{Lu}][\p{L}–-]*){0,3})\.?$/u;
 const names:string[]=[],points:WorksitePoint[]=[],unresolved:string[]=[];
 for(const [index,raw] of sections.entries()){
  const lines=raw.split(/\r?\n/u).map(x=>x.trim()).filter(Boolean);
  const match=heading.exec(lines[0]??"");
  if(!match||Number(match[1])!==index+1||parseWorksiteStatements(raw).rows.some(row=>row.kind==="explicit"||row.kind==="area"))return null;
  const locality=match[3],source="Część "+(index+1)+" – wskazana miejscowość drogi nr "+match[2];
  const hit=lookupRegistry(locality,admin),r=hit.matching.length===1&&!hit.outsideCollision?hit.matching[0]:null;
  if(r&&r[6]!==null&&r[7]!==null){
   names.push(r[0]);
   points.push({label:r[0]+", pow. "+r[4],latitude:r[6],longitude:r[7],accuracy_km:r[2]==="miasto"?10:5,simc:r[1],registry:"GUGiK PRNG "+PRNG_METADATA.exportDate+"; SIMC "+r[1],source});
  }else{names.push(locality);unresolved.push(locality+", gm. "+admin.commune+" – "+source);}
 }
 if(new Set(names.map(normalize)).size!==names.length)return null;
 const set=makeWorksiteSet(points,[...unresolved,"Geometria odcinków dróg wymaga sprawdzenia w projekcie"],false);
 if(!set)return null;
 return {work_location:names.join(", ").slice(0,250),location_review_status:"multi_site",location_review_reason:"Miejsca wskazane w nagłówkach poszczególnych części robót drogowych. Punkty miejscowości są przybliżone; przebieg odcinków wymaga potwierdzenia.",location_review_source:"nagłówki części robót drogowych BZP",worksite_set:set};
}
/** If some original lots have their site named and others do not, fail
 * closed as an incomplete set rather than pin the first known lot. */
export function incompleteBzpLots(scopes:readonly WorksiteEvidence[]):WorksiteEvidence|null{
 if(scopes.length<2||!scopes.some(s=>s.work_location)||!scopes.some(s=>!s.work_location||['missing','area','multi_site'].includes(s.location_review_status)))return null;
 const labels=scopes.map((s,i)=>'Część '+(i+1)+': '+(s.work_location??'miejsce nieustalone'));
 const points=scopes.flatMap(s=>{const simc=/SIMC (\d{7})/.exec(s.location_registry??'')?.[1];return s.location_review_status==='located'&&simc&&s.work_location&&s.latitude!==undefined&&s.longitude!==undefined&&s.location_accuracy_km!==undefined&&s.location_registry&&s.location_review_source?[{label:s.work_location,simc,latitude:s.latitude,longitude:s.longitude,accuracy_km:s.location_accuracy_km,registry:s.location_registry,source:s.location_review_source}]:[]});
 const set=makeWorksiteSet(points,labels,false);return {work_location:labels.join(' · ').slice(0,250),location_review_status:'multi_site',location_review_reason:'Wiele części, nie potwierdzono wszystkich miejsc robót. Nie przypisano pierwszej części do całego zamówienia.',location_review_source:'opisy poszczególnych części BZP',...(set&&{worksite_set:set})};
}
