import type {LocalBipRun,BipIndexResult} from "./local-bip-scan";
export type DirectoryUnit=[id:string,name:string,officeTerc:string,parentId:string|null,parentName:string|null,bipUrl:string|null];
export type UnitDirectory={source:string;sourcePage:string;asOf:string;sourceSha256:string;sourceRows:number;areaCount:number;units:DirectoryUnit[]};
export type CoverageAuthority={id:string;name:string;serviceTerc:string|null;verificationStatus:string;procurementUrl:string|null;planUrl:string|null;platformUrl?:string;verifiedPlanReference?:string;note:string|null};
export type CoverageCatalog={asOf:string;sourcePage:string;authorities:CoverageAuthority[];areas:Record<string,{county:string}>;boundaryAreas:Record<string,{county:string}>;exactBoundary:{sourceDocumentation:string;asOf:string;areas:Record<string,{name:string;minDistanceKm:number;boundaryId:string;version:string}>}};
export const coverageLabels={checked:"Odczytany w ostatnim skanie",limited:"Odczyt częściowy",unavailable:"Niedostępny w ostatnim skanie",configured:"Skonfigurowany, bez odczytu w ostatnim skanie",platform:"Profil na platformie, bez skanu kart",candidate:"Link wymaga weryfikacji",plan:"Tylko indeks planów",missing:"Brak ustalonego indeksu zamówień",unlinked:"Niepowiązany z indeksem po ID"} as const;
export type CoverageStatus=keyof typeof coverageLabels;
export type AuthorityCoverage={authority:CoverageAuthority;status:CoverageStatus;run:BipIndexResult|null};
export type UnitCoverage={unit:DirectoryUnit;authority:AuthorityCoverage|null;status:CoverageStatus};
export type CommuneCoverage={terc:string;name:string;countyCode:string;distance:number;boundaryVersion:string;authorities:AuthorityCoverage[];units:UnitCoverage[]};
export type CountyCoverage={code:string;name:string;communes:CommuneCoverage[];authorities:AuthorityCoverage[];directoryCount:number;knownDaily:number;checked:number;unavailable:number};
export function normalizeDirectory(raw:unknown):UnitDirectory|null{
 if(!raw||typeof raw!=="object")return null;
 const x=raw as UnitDirectory;
 if(Object.keys(x).some(k=>!["source","sourcePage","asOf","sourceSha256","sourceRows","areaCount","units"].includes(k)))return null;
 if(x.source!=="https://aplikacje.gov.pl/app/bip-back/export/subjects/published"||x.sourcePage!=="https://www.gov.pl/web/bip/spis"||!/^20\d\d-\d\d-\d\d$/.test(x.asOf)||!/^[a-f0-9]{64}$/.test(x.sourceSha256)||!Number.isSafeInteger(x.sourceRows)||x.sourceRows<1||!Number.isSafeInteger(x.areaCount)||x.areaCount<1||!Array.isArray(x.units)||x.units.length>2000||x.units.length>x.sourceRows)return null;
 const id=(v:unknown):v is string=>typeof v==="string"&&/^\d{1,15}$/.test(v);
 const title=(v:unknown)=>typeof v==="string"&&v.length>0&&v.length<=500&&!/[\u0000-\u001f\u007f]/u.test(v);
 const safeUrl=(v:unknown)=>{if(v===null)return true;if(typeof v!=="string"||v.length>1000)return false;try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&/^[a-z0-9.-]+$/i.test(u.hostname)&&u.hostname.includes(".");}catch{return false;}};
 if(x.units.some(r=>!Array.isArray(r)||r.length!==6||!id(r[0])||!title(r[1])||!/^\d{7}$/.test(r[2])||r[3]!==null&&!id(r[3])||r[4]!==null&&(!r[3]||!title(r[4]))||!safeUrl(r[5]))||new Set(x.units.map(r=>r[0])).size!==x.units.length)return null;
 return {source:x.source,sourcePage:x.sourcePage,asOf:x.asOf,sourceSha256:x.sourceSha256,sourceRows:x.sourceRows,areaCount:x.areaCount,units:x.units};
}
export function authorityCoverage(a:CoverageAuthority,run:BipIndexResult|null):AuthorityCoverage{
 // Do not attribute a historical scan of a different target to the new index.
 const current=run&&run.sourceId===a.id&&run.url===a.procurementUrl&&a.verificationStatus==="verified-index"&&(run.status==="checked"||run.status==="unavailable")&&typeof run.limited==="boolean"?run:null;
 const status:CoverageStatus=current?current.status==="unavailable"?"unavailable":current.limited?"limited":"checked":a.procurementUrl&&a.verificationStatus==="verified-index"?"configured":a.platformUrl?"platform":a.procurementUrl||a.verificationStatus==="linked-target-needs-runtime-verification"?"candidate":a.planUrl?"plan":"missing";
 return {authority:a,status,run:current};
}
const sort=(a:string,b:string)=>a.localeCompare(b,"pl");
const daily=(r:AuthorityCoverage)=>["checked","limited","configured","unavailable"].includes(r.status);
/** Address and authority service territory are deliberately separate. A linked
 * parent does NOT establish coverage of its children. The official PRG
 * polygons intersect the radius, not every address in those communes. */
export function buildBipGapMatrix(catalog:CoverageCatalog,directory:UnitDirectory,latest:LocalBipRun|null){
 const exact=catalog.exactBoundary.areas,countyNames=new Map<string,string>();
 for(const [code,row] of Object.entries({...catalog.areas,...catalog.boundaryAreas}))countyNames.set(code.slice(0,4),row.county);
 const runById=new Map<string,BipIndexResult>(),duplicate=new Set<string>();
 for(const r of latest&&Number.isFinite(Date.parse(latest.checkedAt))&&Array.isArray(latest.results)?latest.results:[]){if(runById.has(r.sourceId))duplicate.add(r.sourceId);runById.set(r.sourceId,r);}
 const authorities=catalog.authorities.map(a=>authorityCoverage(a,duplicate.has(a.id)?null:runById.get(a.id)??null));
 const idMap=new Map(authorities.map(a=>[a.authority.id,a])),units:UnitCoverage[]=directory.units.filter(u=>Object.hasOwn(exact,u[2])).map(unit=>{const authority=idMap.get(unit[0])??null;return {unit,authority,status:authority?.status??"unlinked"};});
 const communes:CommuneCoverage[]=Object.entries(exact).map(([terc,v])=>({terc,name:v.name,countyCode:terc.slice(0,4),distance:v.minDistanceKm,boundaryVersion:v.version,authorities:authorities.filter(a=>a.authority.serviceTerc===terc),units:units.filter(u=>u.unit[2]===terc)})).sort((a,b)=>a.distance-b.distance||sort(a.name,b.name)||a.terc.localeCompare(b.terc));
 const countyCodes=[...new Set(communes.map(c=>c.countyCode))];
 const counties:CountyCoverage[]=countyCodes.map(code=>{
  const cs=communes.filter(c=>c.countyCode===code),ca=authorities.filter(a=>a.authority.serviceTerc===code),all=[...ca,...cs.flatMap(c=>c.authorities)];
  return {code,name:countyNames.get(code)??code,communes:cs,authorities:ca,directoryCount:cs.reduce((n,c)=>n+c.units.length,0),knownDaily:all.filter(daily).length,checked:all.filter(r=>r.status==="checked"||r.status==="limited").length,unavailable:all.filter(r=>r.status==="unavailable").length};
 }).sort((a,b)=>a.code==="3028"?-1:b.code==="3028"?1:sort(a.name,b.name));
 const unmapped=authorities.filter(a=>{const code=a.authority.serviceTerc;return !code||!countyCodes.includes(code)&&!Object.hasOwn(exact,code);});
 return {counties,communes,units,unmapped,totals:{directoryUnits:units.length,communes:communes.length,counties:counties.length,communesWithoutDirectory:communes.filter(c=>!c.units.length).length,exactIdLinked:units.filter(u=>u.authority).length,registryParentLinked:units.filter(u=>u.unit[4]).length,withoutKnownDaily:units.filter(u=>!u.authority||!daily(u.authority)).length,knownDaily:authorities.filter(daily).length,checked:authorities.filter(r=>r.status==="checked"||r.status==="limited").length,unavailable:authorities.filter(r=>r.status==="unavailable").length}};
}
export const communeKind=(terc:string)=>terc.endsWith("1")?"miejska":terc.endsWith("2")?"wiejska":terc.endsWith("3")?"miejsko-wiejska":"typ nieustalony";
