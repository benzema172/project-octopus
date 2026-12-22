import {distanceKm} from "../../lib/tenders/policy";
import {MAP_HEIGHT,MAP_WIDTH} from "../../lib/tenders/radius-map";
export const PHASES = {
  new:"Nowe", formal:"Analiza formalna", observed:"Obserwowane",
  detailed:"Analiza szczegółowa", priced:"Wycenione", submitted:"Oferta złożona",
  rejected:"Odrzucone", archived:"Zarchiwizowane",
} as const;
export type Phase=keyof typeof PHASES;
export type LocationBucket="inside"|"borderline"|"unknown"|"outside";
export type LocationFilter=LocationBucket|"all";
export const LOCATION_LABELS:Record<LocationFilter,string>={inside:"W promieniu",borderline:"Granica promienia",unknown:"Nieustalone miejsce",outside:"Poza promieniem",all:"Wszystkie miejsca"};
export type Coordinates={latitude?:number|null;longitude?:number|null;location_accuracy_km?:number|null};
type Profile={center_lat:number|null;center_lon:number|null;radius_km:number};
export function hasCoordinates(t:Coordinates): t is Coordinates & {latitude:number;longitude:number}{
  return typeof t.latitude==="number"&&typeof t.longitude==="number"&&Number.isFinite(t.latitude)&&Number.isFinite(t.longitude)&&Math.abs(t.latitude)<=85.05112878&&Math.abs(t.longitude)<=180;
}
export function tenderLocation(tender:Coordinates,profile:Profile){
  if(!hasCoordinates(tender)||profile.center_lat===null||profile.center_lon===null||!Number.isFinite(profile.center_lat)||!Number.isFinite(profile.center_lon))return {distance:null,bucket:"unknown" as LocationBucket,label:"Nie potwierdzono odległości"};
  const distance=distanceKm(profile.center_lat,profile.center_lon,tender.latitude,tender.longitude);
  const rawAccuracy=tender.location_accuracy_km==null?NaN:Number(tender.location_accuracy_km);
  const accuracy=Number.isFinite(rawAccuracy)?Math.max(0,rawAccuracy):2;
  const radius=Number(profile.radius_km);
  const number=distance.toLocaleString("pl-PL",{maximumFractionDigits:1});
  if(accuracy>0&&distance-accuracy<=radius&&distance+accuracy>=radius)return {distance,bucket:"borderline" as LocationBucket,label:`ok. ${number} km – granica promienia, sprawdź adres robót`};
  const inside=distance+accuracy<=radius;
  return {distance,bucket:(inside?"inside":"outside") as LocationBucket,label:`ok. ${number} km w linii prostej${inside?"":" · poza promieniem"}`};
}
export function matchesPhase(status:Phase,filter:string){
  return filter==="all"||(filter==="active"?!["rejected","archived"].includes(status):filter==="participating"?["formal","detailed","priced","submitted"].includes(status):filter==="notParticipating"?["new","observed","rejected","archived"].includes(status):status===filter);
}
export function projectPin(latitude:number,longitude:number,lat:number,lon:number,zoom:number){
  const world=256*2**zoom;
  const merc=(v:number)=>Math.asinh(Math.tan(Math.max(-85.05112878,Math.min(85.05112878,v))*Math.PI/180));
  const dx=(((longitude-lon+540)%360)-180)/360*world;
  const dy=(merc(lat)-merc(latitude))*world/(2*Math.PI);
  const x=MAP_WIDTH/2+dx,y=MAP_HEIGHT/2+dy;
  return {x,y,visible:x>=14&&x<=MAP_WIDTH-14&&y>=14&&y<=MAP_HEIGHT-14};
}
