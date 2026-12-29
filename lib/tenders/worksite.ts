/** Worksite evidence, never buyer headquarters. Scope sources must be the
 * official public notice title, place-of-performance fields, or explicitly
 * extracted procurement description. A city point is representative (+/-5km),
 * not a precise construction address. Ambiguity and multi-site stay unpinned.
 */
import {foldPlace,lookupRegistry,registryHasAlias,registryHasNationalAlias,qualifiersFromTerc,qualifiersFromNuts,PRNG_METADATA,type RegistryPlace,type PlaceQualifiers} from "./prng-registry";
import {makeWorksiteSet,type WorksitePoint,type WorksiteSet} from "./worksite-set";
import {extractAddressQueries,type AddressQuery} from "./worksite-address";
import {numberedPlotMentions} from "./worksite-parcel-hint";
export type LocationReviewStatus="pending"|"located"|"ambiguous"|"multi_site"|"area"|"missing"|"provider_error";
export type WorksiteEvidence={work_location?:string;latitude?:number;longitude?:number;location_accuracy_km?:number;location_registry?:string;locality_query?:string;address_query?:AddressQuery;worksite_set?:WorksiteSet;
  location_review_status:LocationReviewStatus;location_review_reason:string;location_review_source?:string;location_review_candidates?:number;};
type SourceKind="miejsce wskazane w ogłoszeniu"|"tytuł ogłoszenia"|"opis przedmiotu zamówienia"|"zapisane miejsce z ogłoszenia";
type Mention={alias:string;label:string;q:PlaceQualifiers;source:SourceKind;plural?:boolean};
const unique=<T>(a:readonly T[])=>[...new Set(a)];
const clean=(s:string)=>s.trim().replace(/^[\s"„”'():.]+|[\s"„”'();:.]+$/gu,"");
const titleTechnical=/\b(?:zagospodarow|terenow|dostosow|budow|przebudow|rozbudow|remon|termomoderniz|rewitaliz|moderniz|robot|wykop|drog|chodnik|fiber|swiatlowod|kanaliz|wodociag|wentylac|klimatyzac|sanitarn|elektrycz|teletechnicz|fotowolta|instalac|przepompown|kotlown|odwodn|napraw|montaz|konserwac|wymian|zadani|utrzyman|dostaw|projektow|wykonan|obiekt|wyposaz|adaptac|ekspertyz|serwis|przeglad)/u;
const generic=new Set(["ramach","zakresie","formule","budynku","budynkach","miescie","gminie","miejscowosci","ulicy","ul","ulica","al","aleja","pl","plac","os","osiedle","dz","gm","woj","nr","adres","m","obiekt","obreb","rejonie","latach","ciagu","terenie","dzialce","dzialkach","stacji","szkole","obiektach","drodze","przy","spolce","tym","miejscu","odcinku","okresie","celu","zwiazku","czasie","instalacji","budowie","opracowaniu","czesci","okolicach","powiecie","wojewodztwie","wykonaniu","sklad","zespole","lesie","polu","polsce","kraju"]);
const qWord="[\\p{L}]+(?:[-–][\\p{L}]+)*(?: [\\p{L}]+(?:[-–][\\p{L}]+)*)?";
function adminQualifiers(value:string):PlaceQualifiers {
 const q:PlaceQualifiers={};
 const county=new RegExp(`\\b(?:powiat(?:u|owi)?|powiecie|pow\\.)(?:\\s*[:.]\\s*|\\s+)(${qWord})`,"iu").exec(value)?.[1];
 const province=new RegExp(`\\bwoj(?:ew[oó]dztw(?:o|a|ie))?\\.?(?:\\s*[:.]\\s*|\\s+)(${qWord})`,"iu").exec(value)?.[1];
 const commune=new RegExp(`\\b(?:gmin(?:a|y|ie)|gm\\.?)(?:\\s*[:.]\\s*|\\s+)(${qWord})`,"iu").exec(value)?.[1];
 if(county)q.county=county.split(/\s+(?:gmina|gm|woj|na|w|przy|oraz|i|z)\b/i)[0].split(/\s+(?:dla|pod)\b/i)[0].trim();
 if(province)q.province=province.split(/\s+(?:gmina|gm|powiat|pow|na|w|przy|oraz|i|z)\b/i)[0].trim();
 if(commune)q.commune=commune.split(/\s+(?:powiat|pow|woj|na|w|przy|oraz|i|z|dla)\b/i)[0].trim();
 // Most counties/provinces are one adjective; prevent consuming the next
 // unrelated scope token, while preserving hyphenated official names.
 if(q.county?.includes(" "))q.county=q.county.split(" ")[0];
 if(q.province?.includes(" "))q.province=q.province.split(" ")[0];
 return q;
}
function mergeQualifiers(base:PlaceQualifiers,extra:PlaceQualifiers):PlaceQualifiers{return {...base,...Object.fromEntries(Object.entries(extra).filter(([,v])=>v!==undefined))};}
function explicitMention(value:string,source:SourceKind,nuts:PlaceQualifiers={}):Mention[]|null {
 const s=clean(value);if(!s)return [];
 const f=foldPlace(s);
 // Official BZP scope forms can put the administrative hierarchy before a
 // specifically labelled locality. This is not a municipality-wide contract.
 // Require all four labels and a single canonical locality, not buyer fields.
 if(source==="miejsce wskazane w ogłoszeniu"){
  const structured=/^gmina\s+([\p{L}][\p{L} .–-]{0,80}?)\s+powiat\s+([\p{L}][\p{L}–-]{0,60})\s+województwo\s+([\p{L}][\p{L}–-]{0,60})\s+miejscowość\s*[:–-]\s*([\p{L}][\p{L} .–-]{0,80}?)(?=\s+(?:ul\.|ulica\b|działk\w*\b)|\s*$)/iu.exec(s);
  if(structured&&registryHasNationalAlias(structured[4])){
   const [,commune,county,province,alias]=structured;
   return [{alias,label:alias,source,q:mergeQualifiers(nuts,{commune,county,province})}];
  }
 }
 if(/^\s*(?:na terenie\s+)?(?:powiat|pow\.\s|gmin|woj(?:ewodztw[oaie])?\b|obszar|teren)/u.test(f))return null;
 // A comma or semicolon is a list delimiter unless it introduces an
 // administrative qualifier/address; do not make a single pin for a list.
 const parts=s.split(/[,;](?!\s*(?:powiat\b|pow\.\s|gmin[ayie]\b|gm\.?\s|woj\.?\s|województwo\b|ul\.\s|ulica\b|dz\.\s|działk|na\s+działk|obręb\b|nr\b|al\.\s|pl\.\s|os\.\s|kod\b|\d))\s*/iu);
 if(parts.length>1)return parts.flatMap(part=>explicitMention(part,source,nuts)??[]);
 // TED's explicit place field sometimes uses a full stop instead of a comma
 // between localities. Split only if *every* fragment is a known complete
 // registry alias. In particular, do not split ul./gm./woj. or invent names
 // from a free-text description or incomplete address.
 const sentenceParts=s.split(/\.\s+(?=\p{Lu})/u).map(clean);
 if(sentenceParts.length>1&&sentenceParts.every(part=>registryHasAlias(part)))
   return sentenceParts.flatMap(part=>explicitMention(part,source,nuts)??[]);
 const q=mergeQualifiers(nuts,adminQualifiers(s));
 const prefix=s.replace(/^\s*(?:miasto|miejscowość|miejscowości|wieś|m\.)\s*[:.]?\s*/iu,"");
 if(/^\s*miasto\b/iu.test(s))q.city=true;if(/^\s*wieś\b/iu.test(s))q.village=true;
 const name=clean(prefix.split(/[,;]|\b(?:powiat|pow\.|gmina|gm\.|woj\.|województwo|ul\.|ulica|dz\.|działka)\s|\s\d{2}-\d{3}\b/iu)[0]);
 if(!name||generic.has(foldPlace(name)))return textMentions(s,source,q,true);
 // Explicit free-text field may start with a building/address rather than a locality.
 if(!registryHasAlias(name)&&/\b(?:w|we|przy|miejscowości|miasto)\s+/iu.test(name)){
  const mentions=textMentions(name,source,q,true);if(mentions.length)return mentions;
 }
 if(/\b(?:oraz|i|lub)\b/iu.test(name)&&!registryHasAlias(name))return name.split(/\b(?:oraz|i|lub)\b/iu).flatMap(part=>explicitMention(part,source,nuts)??[]);
 if(!/^[\p{L}][\p{L} .–-]{1,100}$/u.test(name)){
  // A full address is not a locality name, but known locality phrases in
  // the official field may still supply a representative place.
  return textMentions(s,source,q,true);
 }
 return [{alias:name,label:name,q,source}];
}
function textMentions(text:string,source:SourceKind,nuts:PlaceQualifiers={},force=false):Mention[] {
 if(!force&&!titleTechnical.test(foldPlace(text)))return [];
 const matches: Mention[]=[];
 const marker=/\b(?:w\s+miejscowości|we\s+miejscowości|w\s+miejscowosci|na\s+terenie\s+miasta|na\s+terenie\s+miejscowości|na\s+terenie\s+miejscowosci|w\s+mieście|w\s+miescie|w\s+mieście|w\s+wsi|we\s+wsi|miejscowość\s*[:.]|miejscowosc\s*[:.]|miejscowości\s*[:.]|miejscowosci\s*[:.]|\bm\.|\bw|\bwe)\s+/giu;
 for(const m of text.matchAll(marker)){
   const start=(m.index??0)+m[0].length,rest=text.slice(start,start+150).replace(/^[\s"„”'(:]+/u,""), words=rest.match(/^([\p{L}]+(?:[-–][\p{L}]+)*(?:[ \t]+[\p{L}]+(?:[-–][\p{L}]+)*){0,5})/u)?.[1]?.split(/\s+/u)??[];
   if(!words.length)continue;
   const strong=foldPlace(m[0]).length>3||/m\./iu.test(m[0]);
   if(generic.has(foldPlace(words[0]))||(!strong&&!/^\p{Lu}/u.test(words[0])))continue;
   // An organization's destination/title is not a statement of the worksite.
   const before=foldPlace(text.slice(Math.max(0,(m.index??0)-110),m.index));
   // A contact/appointment clause may name the municipal office, not the
   // location of works. Restrict this exclusion to an office immediately
   // following an explicit meeting/contact context; actual work at an office
   // (including "remont Urzędu Miejskiego w ...") stays eligible.
   const meetingContext=foldPlace(text.slice(Math.max(0,(m.index??0)-300),m.index));
   if(/\b(?:urzedu|urzedzie) (?:miejskiego|miejskim|gminy|miasta)\s*$/u.test(meetingContext)&&/\b(?:umowieniu wizyty|umowic wizyte|umowienia wizyty|kontaktu z|kontakt z|przedstawicielem)\b[^;.!?]{0,200}$/u.test(meetingContext))continue;
   if(/\b(?:dla|na rzecz|na potrzeby|siedziba zamawiajacego|zasobu geodezyjnego|zgloszeniem do|zgloszenie do|urzedzie|starostwie|kontakt z|uzgodnien z)\b[^;.:]{0,65}$/u.test(before)&&!/(?:ul\.|ulic|zlokalizowan|polozon|adres|lokalizacj)/u.test(before))continue;
   let hit="";for(let i=words.length;i>=1;i--){const phrase=words.slice(0,i).join(" ");if((strong?registryHasNationalAlias(phrase):registryHasAlias(phrase))){hit=phrase;break;}}
   // An explicit locality phrase continued by a proper name must not be
   // shortened to a familiar prefix when the compact index lacks the full
   // name (e.g. Lipnica Wielka versus Lipnica). Ask the exact registry for
   // the whole name; no coordinates until independently confirmed.
   if(strong&&hit){const prefixLength=hit.split(/\s+/u).length;
     const suffix=words.slice(prefixLength).filter((w,i,all)=>all.slice(0,i+1).every(part=>/^\p{Lu}/u.test(part)&&! /^(?:Gmina|Powiat|Województwo|Ul|Ulica|I|II|III|IV|V)$/u.test(part)));
     if(suffix.length)hit=[hit,...suffix].join(" ");
   }
   if(!hit){
    // Name outside the bounded offline index: obtain a strictly exact
    // official lookup only from explicit locality wording.
    if(strong&&/^\p{Lu}/u.test(words[0]))hit=words.slice(0,Math.min(words.length,3)).filter((w,i)=>i===0||/^\p{Lu}/u.test(w)).join(" ");
    else continue;
   }
   const nearby=text.slice(Math.max(0,(m.index??0)-35),start+hit.length+120),q=mergeQualifiers(nuts,adminQualifiers(nearby));
   if(/miast|mieście|miescie/iu.test(m[0]))q.city=true;if(/\bwsi\b/iu.test(m[0]))q.village=true;
   const tail=rest.slice(hit.length);
   if(!strong&&/^\s+\p{Lu}[\p{L}-]+/u.test(tail)&&!/^\s+(?:I|II|III|IV|V)\b/u.test(tail)&&!/^\s+(?:Powiat|Gmina|Województwo)\b/u.test(tail))continue;
   // Even if second name is not in the bounded dictionary, do not claim a
   // single point when the source explicitly states a multi-place list.
   const plural=/^\s*(?:,\s*)?(?:i|oraz|lub|i okolicach)\s+(?:miejscowości\s+)?\p{Lu}/u.test(tail)||/^\s*(?:i|oraz)\s+okolicach\b/iu.test(tail);
   matches.push({alias:hit,label:hit,q,source,plural});
   if(plural){
      const another=/^\s*(?:,\s*)?(?:i|oraz|lub)\s+(?:miejscowości\s+)?([\p{Lu}][\p{L}-]*(?: [\p{Lu}][\p{L}-]*){0,3})/u.exec(tail)?.[1];
      if(another&&registryHasNationalAlias(another))matches.push({alias:another,label:another,q,source});
   }
 }
 // A locality immediately followed by a street name in a stated object
 // address (e.g. "– Potasze ul. Sosnowa 2/2") is also direct evidence.
 // The cadastral district name explicitly identifies a city (not merely
 // a buyer's city). E.g. "obręb 0001 Miasto Słupca" disambiguates a namesake.
 const cityDistrict=/\bobręb\s+\d{4}\s+[Mm]iasto\s+([\p{Lu}][\p{L}-]*(?: [\p{Lu}][\p{L}-]*){0,3})/gu;
 for(const d of text.matchAll(cityDistrict)){
   const parts=d[1].split(/\s+/u);for(let i=parts.length;i>=1;i--){
    const alias=parts.slice(0,i).join(" ");
    if(lookupRegistry(alias,{...nuts,city:true}).matching.length){
      matches.push({alias,label:alias,q:{...nuts,city:true},source});break;
    }
   }
 }
 const addresses=/[–—-]\s*([\p{Lu}][\p{L}-]+(?: [\p{Lu}][\p{L}-]+){0,3})[ ,]+ul\.\s+[\p{Lu}]/gu;
 for(const a of text.matchAll(addresses))if(registryHasAlias(a[1]))matches.push({alias:a[1],label:a[1],q:mergeQualifiers(nuts,adminQualifiers(text.slice(Math.max(0,(a.index??0)-35),(a.index??0)+120))),source});
 return matches;
}
function queryFor(name:string,q:PlaceQualifiers){
 // UUG exact qualifier grammar; only canonical labels, no arbitrary URLs.
 return [name,(q.county??(q.counties?.length===1?q.counties[0]:undefined))&&`powiat ${q.county??q.counties?.[0]}`,q.commune&&`gmina ${q.commune}`,q.province&&`woj. ${q.province}`].filter(Boolean).join(", ");
}
function located(row:RegistryPlace,source:SourceKind):WorksiteEvidence {
 const uncertainty= row[2]==="miasto" ? 10 : 5;
 return {work_location:row[0],latitude:row[6]!,longitude:row[7]!,location_accuracy_km:uncertainty,
   location_registry:`GUGiK PRNG ${PRNG_METADATA.exportDate}; SIMC ${row[1]}`,
   location_review_status:"located",location_review_reason:`Urzędowy punkt miejscowości; przybliżona lokalizacja robót (bufor ${uncertainty} km). ${row[0]}, pow. ${row[4]}, woj. ${row[3]}.`,
   location_review_source:`${source} + GUGiK PRNG, SIMC ${row[1]}`};
}
function missing(reason="W tytule i opisie nie znaleziono potwierdzonej miejscowości robót. Sprawdź oficjalną dokumentację."):WorksiteEvidence{return{location_review_status:"missing",location_review_reason:reason};}
function area(value:string,source:SourceKind,worksite_set?:WorksiteSet|null):WorksiteEvidence{return{work_location:clean(value).slice(0,250),location_review_status:"area",location_review_reason:"Zakres obszarowy lub liniowy; wymaga ustalenia odcinka/adresu, bez pojedynczej pinezki.",location_review_source:source,...(worksite_set&&{worksite_set})};}
function multi(names:string[],source:SourceKind,worksite_set?:WorksiteSet|null):WorksiteEvidence{return{work_location:unique(names).join(", ").slice(0,250),location_review_status:"multi_site",location_review_reason:worksite_set?.completeness==="complete"?"Wszystkie wymienione miejscowości robót potwierdzone w urzędowym rejestrze; każda ma oddzielny punkt przybliżony.":worksite_set?.points.length?"Potwierdzono część miejsc robót. Pozostałe wymagają weryfikacji; zakres nie jest w pełni rozpoznany.":"Ogłoszenie wskazuje kilka miejsc robót. Sprawdź wszystkie odcinki/części; jedna pinezka byłaby myląca.",location_review_source:source,...(worksite_set&&{worksite_set})};}
function pointFromRegistry(row:RegistryPlace,source:SourceKind):WorksitePoint|null{
 if(row[6]===null||row[7]===null||source==="zapisane miejsce z ogłoszenia")return null;
 return {label:row[0]+", pow. "+row[4],latitude:row[6],longitude:row[7],accuracy_km:row[2]==="miasto"?10:5,simc:row[1],registry:"GUGiK PRNG "+PRNG_METADATA.exportDate+"; SIMC "+row[1],source};
}
function multiFromMentions(mentions:Mention[],labels:string[],completeEvidence:boolean):WorksiteEvidence{
 const points:WorksitePoint[]=[],unresolved:string[]=[];
 for(const m of mentions){
  const r=lookupRegistry(m.alias,m.q);
  const p=r.matching.length===1&&!r.outsideCollision?pointFromRegistry(r.matching[0],m.source):null;
  if(p)points.push(p);else unresolved.push([m.label,m.q.county&&"pow. "+m.q.county,m.q.commune&&"gm. "+m.q.commune].filter(Boolean).join(", "));
  if(m.plural){completeEvidence=false;unresolved.push(m.label+" – pozostałe miejsca nieustalone");}
 }
 return multi(labels,mentions[0].source,makeWorksiteSet(points,unresolved,completeEvidence));
}
/** BZP sections are independent lots; all must identify a locality before a
 * complete set can be claimed. Unknown or area lots remain unresolved. */
export function combineWorksiteLots(lots:WorksiteEvidence[]):WorksiteEvidence|undefined{
 if(lots.length<2)return undefined;
 const points:WorksitePoint[]=[],unresolved:string[]=[],names:string[]=[];
 let complete=true;
 for(let i=0;i<lots.length;i++){
  const lot=lots[i];
  if(lot.work_location)names.push(lot.work_location);
  if(lot.worksite_set){points.push(...lot.worksite_set.points);unresolved.push(...lot.worksite_set.unresolved);if(lot.worksite_set.completeness!=="complete")complete=false;continue;}
  const simc=/SIMC (\d{7})/.exec(lot.location_registry??"")?.[1];
  if(lot.location_review_status==="located"&&simc&&typeof lot.latitude==="number"&&typeof lot.longitude==="number"&&typeof lot.location_accuracy_km==="number"&&lot.location_registry&&lot.location_review_source){
   points.push({label:lot.work_location??"Miejscowość",simc,latitude:lot.latitude,longitude:lot.longitude,accuracy_km:lot.location_accuracy_km,registry:lot.location_registry,source:"Część "+(i+1)+" – "+lot.location_review_source});continue;
  }
  unresolved.push(lot.work_location??"Część "+(i+1)+" – miejsce nieustalone");complete=false;
 }
 const distinct=unique(names.map(foldPlace));
 if(distinct.length<2&&new Set(points.map(p=>p.simc)).size<2&&!unresolved.length)return undefined;
 if(distinct.length<2&&new Set(points.map(p=>p.simc)).size<2&&!points.length)return undefined;
 // A source with multiple lots and at least one independently identified
 // site is partial where the remaining lot is missing/area/ambiguous.
 const set=makeWorksiteSet(points,unresolved,complete);
 const result=multi(unique(names.length?names:["Części zamówienia"]), "opis przedmiotu zamówienia",set);
 return {...result,location_review_source:"opisy poszczególnych części BZP"};
}
function decision(mentions:Mention[],completeEvidence=false):WorksiteEvidence|undefined {
 if(!mentions.length)return undefined;
 const mapped=mentions.map(m=>({m,...lookupRegistry(m.alias,m.q)}));
 const labels=unique(mapped.map(a=>{const names=unique((a.matching.length?a.matching:a.all).map(r=>r[0]));return names.length===1?names[0]:a.m.label;}));
 const plural=mapped.some(a=>a.m.plural);
 // Different inflections of the same official place must not look like
 // different worksites. A single corroborated SIMC shared by every mention
 // is stronger than different raw labels. Never collapse an explicit list.
 const candidates=mapped.filter(x=>x.matching.length===1&&!x.outsideCollision);
 const ids=unique(candidates.map(x=>x.matching[0][1]));
 const hit=candidates[0];
 if(!plural&&ids.length===1&&hit&&mapped.every(x=>x.matching.some(r=>r[1]===hit.matching[0][1]))&&hit.matching[0][6]!==null&&hit.matching[0][7]!==null)return located(hit.matching[0],hit.m.source);
 if(plural||unique(labels.map(foldPlace)).length>1||ids.length>1)return multiFromMentions(mentions,labels,completeEvidence);
 // Repeated same-name evidence can add qualifications, but not silently
 // choose between conflicting qualifications.
 if(hit&&mapped.every(x=>(!x.all.length&&!Object.keys(x.m.q).length)||x.matching.some(r=>r[1]===hit.matching[0][1]))&&hit.matching[0][6]!==null&&hit.matching[0][7]!==null)return located(hit.matching[0],hit.m.source);
 const chosen=mapped.slice().sort((a,b)=>Object.keys(b.m.q).length-Object.keys(a.m.q).length)[0],name=labels[0];
 // For ambiguous registry cases, an exact official UUG query can only help
 // when the official evidence includes a corroborating administrative qualifier.
 const known=chosen.all.length>0,qualifiers=Object.keys(chosen.m.q).filter(k=>k!=="city"&&k!=="village");
 const candidateCount=chosen.matching.length+(chosen.outsideCollision?1:0);
 const canonical=unique((chosen.matching.length?chosen.matching:chosen.all).map(r=>r[0]));
 const strictQualifier=qualifiers.includes("county")||qualifiers.includes("commune")||(chosen.m.q.counties?.length===1);
 const pending=(!known||(canonical.length===1&&chosen.matching.length<=1&&strictQualifier))&&!chosen.m.q.city&&!chosen.m.q.village;
 return {work_location:name,locality_query:queryFor(name,chosen.m.q),location_review_status:pending?"pending":"ambiguous",
   location_review_reason:known?`Nazwa nie wskazuje jednej urzędowej miejscowości (${candidateCount||"brak pasującej"}${chosen.outsideCollision?", w tym homonimy poza indeksem":""}). Potrzebna gmina/powiat lub oficjalny adres.`:"Brak ścisłego dopasowania w lokalnym indeksie PRNG. Weryfikacja nazwą i kwalifikatorem w rejestrze GUGiK.",
   location_review_source:chosen.m.source,location_review_candidates:candidateCount||undefined};
}
function extractLocalityWorksite(input:{title:string;officialPlaces?:string[];scope?:string;worksiteNuts?:string[];officialPlacesComplete?:boolean;storedLocation?:string|null}):WorksiteEvidence {
 const title=input.title.replace(/\\"/g,'"').slice(0,4000),scope=(input.scope??"").replace(/\\"/g,'"').slice(0,24000);
 const nuts=qualifiersFromNuts(input.worksiteNuts??[]);
 // A cadastral identifier in procurement scope encodes the official TERC
 // commune (WWPPGG_R.OOOO). Apply only if one actual commune is indicated.
 const cadastralCodes=unique([...scope.matchAll(/\b(\d{6})_([1-9])\.\d{4}(?:\.\d+(?:\/\d+)?)?\b/g)].filter(m=>/obr[eę]b|dzia[łl]k|ewidenc|adres|lokalizac/iu.test(scope.slice(Math.max(0,(m.index??0)-100),m.index))).map(m=>m[1]+m[2]));
 const cadastral=cadastralCodes.length===1?qualifiersFromTerc(cadastralCodes[0]):{};
 const q=mergeQualifiers(nuts,cadastral);

 const ftitle=foldPlace(title);
 const broad=/\b(?:na terenie (?:powiatu|gminy|wojewodztwa)|na terenie dzialania|obwodnic\w*\s+[^;]{0,70}\s+i\s+|od\s+m\.?\s+[^;]{0,100}\bdo\b|na odcinku od\s+[^;]{1,100}\bdo\s+[^;]{1,100})/u.test(ftitle);
 const places=unique((input.officialPlaces??[]).map(clean).filter(Boolean));
 if(broad){
  const ms=places.flatMap(p=>explicitMention(p,"miejsce wskazane w ogłoszeniu",q)??[]);
  const set=ms.length?multiFromMentions(ms,places,false).worksite_set:undefined;
  return area(title,"tytuł ogłoszenia",set?makeWorksiteSet(set.points,[...set.unresolved,"Geometria obszaru lub odcinka niezweryfikowana"],false):undefined);
 }

 if(places.length){const explicit=places.map(p=>explicitMention(p,"miejsce wskazane w ogłoszeniu",q));
 if(explicit.some(p=>p===null)){
   const ms=explicit.flatMap(p=>p??[]);
   if(!ms.length)return area(places.join(", "),"miejsce wskazane w ogłoszeniu");
   const partial=multiFromMentions(ms,places,false);
   const sets=partial.worksite_set;
   return multi(places,"miejsce wskazane w ogłoszeniu",makeWorksiteSet(sets?.points??[],[...(sets?.unresolved??[]),...places.filter((_,i)=>explicit[i]===null)],false));
 }

  const ms=explicit.flatMap(p=>p??[]);
  if(input.officialPlacesComplete===false&&ms.length){
    const partial=multiFromMentions(ms,places,false),set=partial.worksite_set;
    return multi(places,"miejsce wskazane w ogłoszeniu",makeWorksiteSet(set?.points??[],[...(set?.unresolved??[]),"Nie wszystkie części mają wskazaną miejscowość wykonania"],false));
  }
  const result=decision(ms,true);if(result)return result;
 }
 // An explicitly broad object with multiple roads/areas has no one point.

 if(input.storedLocation){const stored=explicitMention(input.storedLocation,"zapisane miejsce z ogłoszenia",q);if(stored===null)return area(input.storedLocation,"zapisane miejsce z ogłoszenia");const remembered=decision(stored);if(remembered?.location_review_status==="multi_site")return remembered;}
 const titles=textMentions(title,"tytuł ogłoszenia",q);
 // Explicit locality-and-house-number syntax on the object being renovated
 // is stronger than an incidental address of the approving authority.
 if(!titles.length){
   const address=/\b(?:obiektu użyteczności publicznej|budynku użyteczności publicznej|budynku mieszkalnego)\s+([\p{Lu}][\p{L}-]+(?: [\p{Lu}][\p{L}-]+){0,2})\s+\d+[A-Za-z]?\b/u.exec(title)?.[1];
   if(address)titles.push({alias:address,label:address,q:mergeQualifiers(q,adminQualifiers(scope.slice(0,600))),source:"tytuł ogłoszenia"});
 }
 const primary=decision(titles);
 const scopes=textMentions(scope,"opis przedmiotu zamówienia",q);
 if(primary?.location_review_status==="multi_site")return primary;
 if(primary){
  // Only corroborating same-place scope can refine ambiguity in the title;
  // an unrelated school/office/certifying institution in description cannot
  // replace a confirmed title worksite. Contradictory explicit fields above
  // remain distinguished as multi-site.
  const same=scopes.filter(m=>titles.some(t=>{const a=lookupRegistry(t.alias,t.q).all,b=lookupRegistry(m.alias,m.q).all;return a.some(x=>b.some(y=>x[1]===y[1]));}));
  if(same.length){const refined=decision([...titles,...same]);if(refined?.location_review_status==="located"&&(primary.location_review_status==="located"||numberedPlotMentions(scope)<=1))return refined;
    // A precise administrative qualifier in the actual scope may require a
    // registry query when the locality is beyond the compact index. Retain
    // that qualified pending query; do not revert to the bare ambiguous title.
    const qualified=decision(same);
    if(primary.location_review_status!=="located"&&qualified?.location_review_status==="pending"&&qualified.locality_query&&/\b(?:gmina|powiat)\b/u.test(qualified.locality_query)&&!same.some(m=>m.plural))return qualified;
  }
  if(primary.location_review_status==="located")return primary;
  // A previous official stored name can only refine if it refers to the same locality.
  if(input.storedLocation){const stored=explicitMention(input.storedLocation,"zapisane miejsce z ogłoszenia",q);if(stored){const refined=decision([...titles,...stored]);if(refined?.location_review_status==="located")return refined;}}
  return primary;
 }
 const wide=/\b(?:sieci wodociągowej|sieci kanalizacyjnej|sieci drogowej|infrastruktury)\s+miasta\s+([\p{Lu}][\p{L}-]+(?: [\p{Lu}][\p{L}-]+){0,2})/u.exec(scope)?.[1];
 if(wide)return area("miasto "+wide,"opis przedmiotu zamówienia");
 const fromScope=decision(scopes);if(fromScope)return fromScope;
 if(/\blokal[ei] mieszkaln/u.test(ftitle)&&/\b(?:w poszczegolnych lokalach|w lokalach mieszkalnych)\b/u.test(foldPlace(scope))){
  return area("Lokale mieszkalne – brak wykazu adresów","opis przedmiotu zamówienia",makeWorksiteSet([],["Adresy poszczególnych lokali wymagają weryfikacji w dokumentach zamówienia"],false));
 }
 if(input.storedLocation){const stored=explicitMention(input.storedLocation,"zapisane miejsce z ogłoszenia",q);if(stored===null)return area(input.storedLocation,"zapisane miejsce z ogłoszenia");const result=decision(stored);if(result)return result;}
 return missing(nuts.province?`Wskazano wyłącznie region wykonania (${nuts.province}); brak miejscowości. Sprawdź zakres robót.`:undefined);
}

/** Full exact address evidence is carried separately from the approximate
 * locality result. Do not convert a multi-site or area notice into one pin.
 */
export function extractWorksite(input:Parameters<typeof extractLocalityWorksite>[0]):WorksiteEvidence{
 const base=extractLocalityWorksite(input);
 if(["area","multi_site"].includes(base.location_review_status))return base;
 const q=qualifiersFromNuts(input.worksiteNuts??[]);
 const simc=/SIMC (\d{7})/.exec(base.location_registry??"")?.[1];
 const resolvedCity=base.location_review_status==="located"&&simc&&base.work_location&&!base.location_review_source?.startsWith("zapisane miejsce")?{city:base.work_location.split(",")[0],simc}:undefined;
 const raw=extractAddressQueries({title:input.title,scope:input.scope??"",officialPlaces:input.officialPlaces??[],resolvedCity},q);
 const candidates=raw.filter(c=>simc?c.simcs.includes(simc):!base.work_location||lookupRegistry(base.work_location.split(",")[0]).matching.some(r=>c.simcs.includes(r[1])));
 if(candidates.length>1){
  const names=candidates.map(c=>[c.city,c.street,c.number].join(" "));
  // Two addresses in the same locality cannot be represented by duplicate
  // approximate locality points. Keep distinct explicit addresses unresolved.
  return multi(names,candidates[0].source,makeWorksiteSet([],names,false));
 }
 if(candidates.length===1)return {...base,address_query:simc?{...candidates[0],simcs:[simc]}:candidates[0],...(!base.latitude&&{location_review_status:"pending",location_review_reason:"Ogłoszenie wskazuje pełny adres robót; oczekuje na ścisłą weryfikację w rejestrze PRG."})};
 return base;
}
