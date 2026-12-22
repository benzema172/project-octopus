/**
 * GUGiK UUG (PRG/TERYT): https://services.gugik.gov.pl/uug/opis.html
 * Read-only exact locality lookup. No buyer addresses, arbitrary URLs, or
 * nearest-match guessing. WGS84 x=longitude/y=latitude verified against UUG.
 * Returned points represent localities, not actual construction locations.
 */
const UUG = "https://services.gugik.gov.pl/uug/";
const fold = (value: string) => value.trim().toLowerCase().replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"");
const object = (value: unknown): Record<string,unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : undefined;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const namePattern = /^[\p{L}][\p{L} -]{1,79}$/u;
type Qualifier = { field: "county" | "commune" | "voivodeship"; value: string };
export function parseLocalityQuery(value:string) {
  const [name,...parts]=value.split(",").map(x=>x.trim());
  if(!namePattern.test(name)||/\b(?:i|oraz|lub|okolice|teren|miejscowosc)\b/.test(fold(name)))return null;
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
type GeographicNotice = { work_location?:string; latitude?:number; longitude?:number; location_accuracy_km?:number; location_registry?:string; locality_query?:string; is_update?:boolean };
export async function enrichLocalities<T extends GeographicNotice>(notices:T[], fetchImpl:typeof fetch=fetch, limit=20, priority:(notice:T)=>number=()=>0) {
  const groups=new Map<string,T[]>();
  for(const notice of notices){
    if(notice.is_update||notice.latitude!==undefined||!notice.locality_query||!parseLocalityQuery(notice.locality_query))continue;
    const key=fold(notice.locality_query);
    const group=groups.get(key);
    if(group)group.push(notice);else groups.set(key,[notice]);
  }
  const queue=[...groups.values()].sort((a,b)=>Math.max(...b.map(priority))-Math.max(...a.map(priority))).slice(0,limit);
  const overall=AbortSignal.timeout(8500);
  let stop=false, attempted=0, matched=0, unavailable=0;
  async function worker(){
    while(queue.length&&!stop&&!overall.aborted){
      const group=queue.shift()!;
      const query=parseLocalityQuery(group[0].locality_query!)!;
      const url=new URL(UUG);
      url.search=new URLSearchParams({request:"GetAddress",address:query.name,accuracy:"1",srid:"4326"}).toString();
      attempted++;
      try{
        const signal=AbortSignal.any([overall,AbortSignal.timeout(3000)]);
        const response=await fetchImpl(url,{headers:{Accept:"application/json","User-Agent":"TenderLoop/1.1 (Project Octopus)"},cache:"no-store",redirect:"error",signal});
        if(!response.ok){unavailable++;if([403,429].includes(response.status))stop=true;try{await response.body?.cancel()}catch{/* no retry */}continue;}
        const body=await response.text();
        if(body.length>200000){unavailable++;continue;}
        const resolved=parseUugLocality(JSON.parse(body),query);
        if(resolved){for(const row of group)Object.assign(row,resolved);matched+=group.length;}
      }catch{unavailable++;}
    }
  }
  await Promise.all([worker(),worker()]);
  return {lookupCandidates:groups.size,attempted,matched,unavailable,deferred:groups.size-attempted};
}
