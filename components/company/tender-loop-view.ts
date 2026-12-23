import {distanceKm} from "../../lib/tenders/policy";
import {MAP_HEIGHT,MAP_WIDTH} from "../../lib/tenders/radius-map";
export const PHASES = {
  new:"Nowe", formal:"Analiza formalna", observed:"Obserwowane",
  detailed:"Analiza szczegółowa", priced:"Wycenione", submitted:"Oferta złożona",
  rejected:"Odrzucone", archived:"Zarchiwizowane",
} as const;
export type Phase=keyof typeof PHASES;
/** Presentation only: an analysis is not proof of a submitted offer. */
export const PHASE_PARTICIPATION:Record<Phase,string>={
  new:"Do decyzji",observed:"Tylko obserwacja",formal:"Analiza · oferta niezłożona",
  detailed:"Analiza · oferta niezłożona",priced:"Wycena · oferta niezłożona",
  submitted:"Oferta złożona",rejected:"Odrzucone",archived:"Zarchiwizowane",
};
export const MAP_STAGE_GROUPS:{label:string;phases:Phase[]}[]=[
  {label:"Do decyzji / obserwacja",phases:["new","observed"]},
  {label:"Analiza i wycena · przed złożeniem",phases:["formal","detailed","priced"]},
  {label:"Oferta złożona",phases:["submitted"]},
  {label:"Odrzucone / archiwum",phases:["rejected","archived"]},
];
export function mapPhaseLabel(filter:string){
  if(filter==="active")return "Aktywne (w tym nowe i obserwowane)";
  if(filter==="participating")return "Analiza, wycena lub oferta złożona";
  if(filter==="notParticipating")return "Bez aktywnego udziału";
  if(filter==="all")return "Wszystkie etapy";
  return PHASES[filter as Phase]??"Wybrany etap";
}

export type LocationBucket="inside"|"borderline"|"mixed"|"unknown"|"outside";
export type LocationFilter=LocationBucket|"all"|"local"|"partial"|"multi";
export const LOCATION_LABELS:Record<LocationFilter,string>={inside:"W promieniu",borderline:"Granica promienia",mixed:"W zasięgu i poza nim",unknown:"Nieustalone / niepełne miejsce",outside:"Poza promieniem",all:"Wszystkie miejsca",local:"Lokalne: w promieniu, graniczne i mieszane",partial:"Niepełny zestaw miejsc",multi:"Wiele miejsc robót"};
export type Coordinates={latitude?:number|null;longitude?:number|null;location_accuracy_km?:number|null};
export type WorksitePoint={label:string;latitude:number;longitude:number;accuracy_km:number;simc:string;registry:string;source:string};
export type WorksiteSet={completeness:"complete"|"partial";expected_count:number|null;points:WorksitePoint[];unresolved:string[]};
export type WorksiteRange="all_inside"|"all_outside"|"mixed"|"borderline"|"unknown";
export type SitePointRange={simc:string;label:string;distance_km:number|null;range:"inside"|"outside"|"borderline"|"unknown"};
export type WorksiteFields={worksite_set?:WorksiteSet|null;worksite_range?:WorksiteRange|null;worksite_point_ranges?:SitePointRange[]|null};
export type TenderCoordinates=Coordinates & WorksiteFields & {work_location?:string|null;location_registry?:string|null;location_review_source?:string|null;location_review_status?:string|null};
type Profile={center_lat:number|null;center_lon:number|null;radius_km:number};
export function hasCoordinates(t:Coordinates): t is Coordinates & {latitude:number;longitude:number}{
  return typeof t.latitude==="number"&&typeof t.longitude==="number"&&Number.isFinite(t.latitude)&&Number.isFinite(t.longitude)&&Math.abs(t.latitude)<=85.05112878&&Math.abs(t.longitude)<=180;
}
export function pointLocation(tender:Coordinates,profile:Profile){
  if(!hasCoordinates(tender)||profile.center_lat===null||profile.center_lon===null||!Number.isFinite(profile.center_lat)||!Number.isFinite(profile.center_lon))return {distance:null,bucket:"unknown" as Exclude<LocationBucket,"mixed">,label:"Nie potwierdzono odległości"};
  const distance=distanceKm(profile.center_lat,profile.center_lon,tender.latitude,tender.longitude);
  const rawAccuracy=tender.location_accuracy_km==null?NaN:Number(tender.location_accuracy_km);
  const accuracy=Number.isFinite(rawAccuracy)?Math.max(0,rawAccuracy):2;
  const radius=Number(profile.radius_km);
  const number=distance.toLocaleString("pl-PL",{maximumFractionDigits:1});
  if(accuracy>0&&distance-accuracy<=radius&&distance+accuracy>=radius)return {distance,bucket:"borderline" as const,label:`ok. ${number} km – granica promienia, sprawdź adres robót`};
  const inside=distance+accuracy<=radius;
  return {distance,bucket:inside?"inside" as const:"outside" as const,label:`ok. ${number} km w linii prostej${inside?"":" · poza promieniem"}`};
}
export type TenderMapSite={key:string;label:string;latitude:number;longitude:number;location_accuracy_km?:number|null;registry?:string|null;source?:string|null;simc?:string;legacy:boolean};
export function tenderMapSites(tender:TenderCoordinates&{id:string}):TenderMapSite[]{
  if(tender.worksite_set!=null){
    const unique=new Set<string>();
    const sites:TenderMapSite[]=[];
    for(const point of tender.worksite_set.points??[]){
      if(!point.simc||unique.has(point.simc)||!hasCoordinates(point)||!Number.isFinite(point.accuracy_km)||point.accuracy_km<0)continue;
      unique.add(point.simc);
      sites.push({key:`${tender.id}:${point.simc}`,label:point.label,latitude:point.latitude,longitude:point.longitude,location_accuracy_km:point.accuracy_km,registry:point.registry,source:point.source,simc:point.simc,legacy:false});
    }
    return sites;
  }
  return hasCoordinates(tender)?[{key:`${tender.id}:legacy`,label:tender.work_location??"Miejsce robót",latitude:tender.latitude,longitude:tender.longitude,location_accuracy_km:tender.location_accuracy_km,registry:tender.location_registry??tender.location_review_source,legacy:true}]:[];
}
export function worksiteSummary(tender:TenderCoordinates){
  if(tender.worksite_set==null)return null;
  const sites=tenderMapSites({...tender,id:"summary"});
  const set=tender.worksite_set;
  const complete=set.completeness==="complete"&&sites.length>0&&(set.unresolved??[]).length===0&&(set.expected_count==null||set.expected_count===sites.length)&&sites.length===(set.points??[]).length;
  return {complete,known:sites.length,expected:set.expected_count,unresolved:set.unresolved??[],multi:tender.location_review_status!=="area"&&(sites.length+(set.unresolved??[]).length>1||(set.expected_count??0)>1)};
}
export function tenderLocation(tender:TenderCoordinates,profile:Profile){
  const summary=worksiteSummary(tender);
  if(!summary)return pointLocation(tender,profile);
  const locations=tenderMapSites({...tender,id:"aggregate"}).map(site=>pointLocation(site,profile));
  const inside=locations.filter(p=>p.bucket==="inside").length,outside=locations.filter(p=>p.bucket==="outside").length,borderline=locations.filter(p=>p.bucket==="borderline").length;
  const prefix=`${summary.known}${summary.expected!=null?`/${summary.expected}`:""} potwierdzonych miejsc`;
  // A partial site list never implies the whole case is within/outside the search area.
  if(!summary.complete||!locations.length||locations.some(p=>p.bucket==="unknown"))return {distance:null,bucket:"unknown" as const,label:`${prefix} · ${summary.complete?"nieustalony środek lub odległość":"niepełny zestaw"}${inside&&outside?" · znane miejsca w zasięgu i poza nim":""}`};
  if(inside&&outside)return {distance:null,bucket:"mixed" as const,label:`${prefix} · ${inside} w zasięgu, ${outside} poza nim${borderline?`, ${borderline} graniczne`:""}`};
  if(borderline)return {distance:null,bucket:"borderline" as const,label:`${prefix} · ${borderline} na granicy promienia`};
  return {distance:null,bucket:inside?"inside" as const:"outside" as const,label:`${prefix} · wszystkie ${inside?"w promieniu":"poza promieniem"}`};
}
export function matchesLocation(tender:TenderCoordinates,profile:Profile,filter:LocationFilter){
  if(filter==="all")return true;
  if(filter==="local")return ["inside","borderline","mixed"].includes(tenderLocation(tender,profile).bucket);
  const summary=worksiteSummary(tender);
  if(filter==="partial")return !!summary&&!summary.complete;
  if(filter==="multi")return !!summary?.multi;
  return tenderLocation(tender,profile).bucket===filter;
}
export function matchesPhase(status:Phase,filter:string){
  return filter==="all"||(filter==="active"?!["rejected","archived"].includes(status):filter==="participating"?["formal","detailed","priced","submitted"].includes(status):filter==="notParticipating"?["new","observed","rejected","archived"].includes(status):status===filter);
}
/** Cluster in map-logical pixels so a 34px tap target remains separated on phones. */
export function mapClusterDistance(viewportWidth:number){
  const desired=viewportWidth<600?46:38;
  return Math.max(27,Math.min(110,desired*MAP_WIDTH/Math.max(1,viewportWidth)));
}
export function projectPin(latitude:number,longitude:number,lat:number,lon:number,zoom:number){
  const world=256*2**zoom;
  const merc=(v:number)=>Math.asinh(Math.tan(Math.max(-85.05112878,Math.min(85.05112878,v))*Math.PI/180));
  const dx=(((longitude-lon+540)%360)-180)/360*world;
  const dy=(merc(lat)-merc(latitude))*world/(2*Math.PI);
  const x=MAP_WIDTH/2+dx,y=MAP_HEIGHT/2+dy;
  return {x,y,visible:x>=14&&x<=MAP_WIDTH-14&&y>=14&&y<=MAP_HEIGHT-14};
}
