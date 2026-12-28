/** Server-side compact public GUGiK PRNG registry (snapshot, no network).
 * All aliases in the indexed area are checked against the national register,
 * including same-named localities elsewhere in Poland. No nearest-name guessing.
 * Registry points are representative locality points, not exact worksites.
 */
import { gunzipSync } from "node:zlib";
import chunks,{PRNG_METADATA,PRNG_BLOCKERS,PRNG_PROVINCES,PRNG_COUNTIES} from "./prng-data";
import tercEncoded from "./prng-data/terc";
import { NUTS_COUNTIES } from "./nuts-counties";
export {PRNG_METADATA};
export const foldPlace=(value:string)=>value.toLowerCase().replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"").replace(/[-–—]/g," ").replace(/\s+/gu," ").trim();
export type RegistryPlace=readonly [name:string,simc:string,kind:string,province:string,county:string,commune:string,latitude:number|null,longitude:number|null,aliases:readonly string[]];
export type PlaceQualifiers={province?:string;county?:string;counties?:readonly string[];commune?:string;city?:boolean;village?:boolean};
let index:Map<string,RegistryPlace[]>|undefined;
let blockers:Map<string,[number,number,number[]]>|undefined;
function registry(){
  if(index)return index;
  const map=new Map<string,RegistryPlace[]>();
  for(const chunk of chunks){
    const rows=JSON.parse(gunzipSync(Buffer.from(chunk,"base64")).toString("utf8")) as RegistryPlace[];
    for(const row of rows)for(const alias of row[8]){
      const entries=map.get(alias);if(entries)entries.push(row);else map.set(alias,[row]);
    }
  }
  const bmap=new Map<string,[number,number,number[]]>();
  for(const chunk of PRNG_BLOCKERS){const rows=JSON.parse(gunzipSync(Buffer.from(chunk,"base64")).toString("utf8")) as [string,number,number,number[]][];for(const [alias,count,mask,counties] of rows)bmap.set(alias,[count,mask,counties]);}
  blockers=bmap;index=map;return map;
}
function adminMatch(value:string,expected:string){
  const a=foldPlace(value),b=foldPlace(expected);
  if(!a||!b)return false;
  if(a===b)return true;
  // Administrative adjectives in locative/genitive, not free-text substring matching.
  const adjective=(s:string)=>s.replace(/(?:kiego|kiemu|kich|kim|kiego|kie|kiej|ki)$/,"k").replace(/(?:skiego|skim|skiego|skie|skiej|ski)$/,"sk").replace(/(?:iego|iemu|ich|im|ie|iej|i)$/,"i").replace(/(?:ego|emu|ych|ym|e|ej|y)$/,"y");
  return adjective(a)===adjective(b);
}
function communeMatch(value:string,expected:string){
  if(adminMatch(value,expected))return true;
  return Boolean(registry().get(foldPlace(expected))?.some(row=>foldPlace(row[0])===foldPlace(expected)&&row[8].includes(foldPlace(value))));
}
export function lookupRegistry(alias:string,requested:PlaceQualifiers={}){
  // A named commune in the actual worksite statement can supply missing
  // county/province ONLY if its name identifies one administrative path
  // in the complete pinned national TERC register. Never a buyer fallback.
  const derived=requested.commune?uniqueCommuneQualifiers(requested.commune):null;
  const compatible=derived&&(!requested.county||adminMatch(requested.county,derived.county!))&&(!requested.province||adminMatch(requested.province,derived.province!))&&(!requested.counties?.length||requested.counties.some(c=>adminMatch(c,derived.county!)));
  const q=compatible?{...requested,county:requested.county??derived.county,province:requested.province??derived.province}:requested;
  const entries=registry().get(foldPlace(alias))??[];
  const matching=entries.filter(row=>!q.province||adminMatch(row[3],q.province))
    .filter(row=>!q.county||adminMatch(row[4],q.county))
    .filter(row=>!q.counties?.length||q.counties.some(c=>adminMatch(row[4],c)))
    .filter(row=>!q.commune||communeMatch(q.commune,row[5]))
    .filter(row=>!q.city||row[2]==="miasto")
    .filter(row=>!q.village||row[2]==="wieś");
  const omitted=blockers?.get(foldPlace(alias));
  const provinceIndex=q.province?PRNG_PROVINCES.findIndex(p=>adminMatch(p,q.province!)):-1;
  // All cities nationwide are included; otherwise an omitted province or
  // unknown province collision remains ambiguous until exact live lookup.
  const relevantCounties=q.county?[q.county]:q.counties??[];
  const omittedCountyMatch=Boolean(!relevantCounties.length||omitted?.[2].some(i=>!PRNG_COUNTIES[i]||relevantCounties.some(c=>adminMatch(PRNG_COUNTIES[i],c))));
  const outsideCollision=Boolean(!q.city&&omitted&&omittedCountyMatch&&(provinceIndex<0||((1<<provinceIndex)|(1<<16))&omitted[1]));
  return {all:entries,matching,outsideCollision};
}
export function provinceFromNuts(values:readonly string[]):string|undefined {
  // GUS NUTS 2024: https://stat.gov.pl/statystyka-regionalna/jednostki-terytorialne/klasyfikacja-nuts/klasyfikacja-nuts-w-polsce
  const mapping:Record<string,string>={PL21:"małopolskie",PL22:"śląskie",PL41:"wielkopolskie",PL42:"zachodniopomorskie",PL43:"lubuskie",PL51:"dolnośląskie",PL52:"opolskie",PL61:"kujawsko-pomorskie",PL62:"warmińsko-mazurskie",PL63:"pomorskie",PL71:"łódzkie",PL72:"świętokrzyskie",PL81:"lubelskie",PL82:"podkarpackie",PL84:"podlaskie",PL91:"mazowieckie",PL92:"mazowieckie"};
  const codes=values.map(v=>v.toUpperCase().trim());if(!codes.length||codes.some(v=>!/^PL\d{2}[0-9A-Z]?$/.test(v)||!mapping[v.slice(0,4)]))return undefined;
  const unique=[...new Set(codes.map(v=>mapping[v.slice(0,4)]))];return unique.length===1?unique[0]:undefined;
}
export function qualifiersFromNuts(values:readonly string[]):PlaceQualifiers{
 const province=provinceFromNuts(values);if(!province)return {};
 const codes=[...new Set(values.map(v=>v.trim().toUpperCase()))];const counties=codes.every(c=>NUTS_COUNTIES[c])?[...new Set(codes.flatMap(c=>NUTS_COUNTIES[c]))]:undefined;
 return {province,...(counties&&{counties})};
}
export function registryHasAlias(alias:string){return registry().has(foldPlace(alias));}
/** Known national collision aliases, including blocked homonyms omitted from
 * the compact coordinate index. This is not a full nationwide name catalogue.
 * Membership supplies no point or qualification. */
export function registryHasNationalAlias(alias:string){const key=foldPlace(alias);return registry().has(key)||Boolean(blockers?.has(key));}
export function registryCoverage(){return {aliases:registry().size,...PRNG_METADATA};}

let tercIndex:Record<string,[string,string,string]>|undefined;
let communeIndex:Map<string,PlaceQualifiers|null>|undefined;
function nationalTerc(){return tercIndex??=JSON.parse(gunzipSync(Buffer.from(tercEncoded,"base64")).toString("utf8")) as Record<string,[string,string,string]>;}
/** Unambiguous administrative path, not geocoded coordinates. Urban/rural
 * TERC entries with the identical county and province corroborate the same
 * path. A commune name repeated in different counties is never expanded. */
export function uniqueCommuneQualifiers(name:string):PlaceQualifiers|null{
 const key=foldPlace(name);if(!key)return null;
 if(!communeIndex){
  const map=new Map<string,PlaceQualifiers|null>();
  const rows=Object.values(nationalTerc());
  // Pinned complete national snapshot; fail closed if a subsequent data
  // generation unintentionally provides only a regional subset.
  if(rows.length!==2479||new Set(rows.map(r=>foldPlace(r[0]))).size!==16)return null;
  for(const [province,county,commune] of rows){
   const k=foldPlace(commune),prior=map.get(k);
   if(prior===undefined)map.set(k,{province,county,commune});
   else if(prior&&(foldPlace(prior.province!)!==foldPlace(province)||foldPlace(prior.county!)!==foldPlace(county)))map.set(k,null);
  }
  communeIndex=map;
 }
 return communeIndex.get(key)??null;
}
export function qualifiersFromTerc(code:string):PlaceQualifiers{
 if(!/^\d{7}$/.test(code))return {};
 const index=nationalTerc();
 // TERC 4 and 5 are respectively the town and rural part of an exact
 // urban-rural municipality (type 3). The compact PRNG index contains the
 // parent commune, not its subcodes. This supplies administrative qualifiers
 // only, never a locality coordinate or proof the parcel exists.
 // https://bdl.stat.gov.pl/BDL/metadane/teryt/rodzaj
 const hit=index[code]??(/[45]$/.test(code)?index[code.slice(0,6)+"3"]:undefined);return hit?{province:hit[0],county:hit[1],commune:hit[2]}:{};
}

/** Deliberately only a boolean overlap hint for deferred review. A named
 * locality omitted from the compact index may have an official county/commune
 * which contains other registry points near the selected radius. This never
 * returns those points as the missing locality's coordinates. */
let canonicalRows:RegistryPlace[]|undefined;
export function administrativeAreaMayOverlap(q:PlaceQualifiers,near:(row:RegistryPlace)=>boolean){
 if(!q.county&&!q.commune&&!q.counties?.length)return false;
 if(!canonicalRows){const uniq=new Map<string,RegistryPlace>();for(const rows of registry().values())for(const row of rows)uniq.set(row[1],row);canonicalRows=[...uniq.values()];}
 return canonicalRows.some(row=>(!q.province||adminMatch(row[3],q.province))&&(!q.county||adminMatch(row[4],q.county))&&(!q.counties?.length||q.counties.some(c=>adminMatch(row[4],c)))&&(!q.commune||communeMatch(q.commune,row[5]))&&near(row));
}
