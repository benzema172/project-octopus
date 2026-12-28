import {BZP_PROVINCES,isBzpProvince} from './bzp-regions';
import {foldPlace,lookupRegistry,uniqueCommuneQualifiers,PRNG_METADATA} from './prng-registry';
import {makeWorksiteSet} from './worksite-set';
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
/** If some original lots have their site named and others do not, fail
 * closed as an incomplete set rather than pin the first known lot. */
export function incompleteBzpLots(scopes:readonly WorksiteEvidence[]):WorksiteEvidence|null{
 if(scopes.length<2||!scopes.some(s=>s.work_location)||!scopes.some(s=>!s.work_location||['missing','area','multi_site'].includes(s.location_review_status)))return null;
 const labels=scopes.map((s,i)=>'Część '+(i+1)+': '+(s.work_location??'miejsce nieustalone'));
 const points=scopes.flatMap(s=>{const simc=/SIMC (\d{7})/.exec(s.location_registry??'')?.[1];return s.location_review_status==='located'&&simc&&s.work_location&&s.latitude!==undefined&&s.longitude!==undefined&&s.location_accuracy_km!==undefined&&s.location_registry&&s.location_review_source?[{label:s.work_location,simc,latitude:s.latitude,longitude:s.longitude,accuracy_km:s.location_accuracy_km,registry:s.location_registry,source:s.location_review_source}]:[]});
 const set=makeWorksiteSet(points,labels,false);return {work_location:labels.join(' · ').slice(0,250),location_review_status:'multi_site',location_review_reason:'Wiele części, nie potwierdzono wszystkich miejsc robót. Nie przypisano pierwszej części do całego zamówienia.',location_review_source:'opisy poszczególnych części BZP',...(set&&{worksite_set:set})};
}
