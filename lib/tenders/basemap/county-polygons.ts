import packed from "./county-polygons-data";
import {mapProjection,MAP_WIDTH,MAP_HEIGHT,type MapPixel,type MapView} from "../radius-map";

/** Named, generalized official Polish PRG boundaries, separate from worksite filtering. */
const SCALE=100000, EARTH_KM=6371, RAD=Math.PI/180;
type Coordinate=readonly [lon:number,lat:number];
type PackedCounty=readonly [terc:string,name:string,bounds:readonly number[],polygons:readonly (readonly (readonly number[])[])[]];
type Vector=readonly [number,number,number];
export type CountyArea={terc:string;name:string;color:string;distanceKm:number};
export type CountyMapArea=CountyArea&{path:string;polygons:MapPixel[][][]};
const counties=packed as unknown as readonly PackedCounty[];
const PALETTE=["#b0cfe4","#e5c7a6","#c0d8bc","#c8bce6","#e3bed1","#a9d8d1","#e5d99c","#b7c8e5","#d5c6b1","#c7d7a4","#e4b7b0","#c6c7d6"];
const overlaps=(a:readonly number[],b:readonly number[])=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
// Adjacent counties must not accidentally share a hue. Bounding-box overlap is
// deliberately conservative: assign across the whole bundled area once, so a
// county retains its colour when the radius or viewport changes.
const colors=new Map<string,string>();
for(let i=0;i<counties.length;i++){
  const county=counties[i],occupied=new Set(counties.slice(0,i).filter(previous=>overlaps(previous[2],county[2])).map(previous=>colors.get(previous[0])));
  const offset=(Number(county[0])*7)%PALETTE.length;
  colors.set(county[0],PALETTE.map((_,j)=>PALETTE[(j+offset)%PALETTE.length]).find(color=>!occupied.has(color))??PALETTE[offset]);
}
const byId=new Map(counties.map(county=>[county[0],county]));
const decodedCache=new Map<string,Coordinate[][][]>();
function decoded(county:PackedCounty){
  const existing=decodedCache.get(county[0]);if(existing)return existing;
  const result=county[3].map(polygon=>polygon.map(ring=>{
    let x=0,y=0;const points:Coordinate[]=[];
    for(let i=0;i<ring.length;i+=2){x+=ring[i];y+=ring[i+1];points.push([x/SCALE,y/SCALE]);}
    return points;
  }));
  decodedCache.set(county[0],result);return result;
}
function inRing<T>(point:Coordinate,ring:readonly T[],xy:(value:T)=>Coordinate){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [ax,ay]=xy(ring[i]),[bx,by]=xy(ring[j]);
    if((ay>point[1])!==(by>point[1])&&point[0]<(bx-ax)*(point[1]-ay)/(by-ay)+ax)inside=!inside;
  }
  return inside;
}
function inPolygons<T>(point:Coordinate,polygons:readonly (readonly (readonly T[])[])[],xy:(value:T)=>Coordinate){
  return polygons.some(rings=>rings.length>0&&inRing(point,rings[0],xy)&&!rings.slice(1).some(ring=>inRing(point,ring,xy)));
}
const sphere=([lon,lat]:Coordinate):Vector=>{const a=lat*RAD,b=lon*RAD,c=Math.cos(a);return [c*Math.cos(b),c*Math.sin(b),Math.sin(a)];};
const dot=(a:Vector,b:Vector)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Vector,b:Vector):Vector=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=(a:Vector)=>Math.hypot(...a);
const angle=(a:Vector,b:Vector)=>Math.atan2(length(cross(a,b)),dot(a,b));
function segmentDistance(center:Vector,a:Vector,b:Vector){
  const n=cross(a,b),norm=length(n),ends=Math.min(angle(center,a),angle(center,b));
  if(norm<1e-14)return ends;
  const normal=n.map(v=>v/norm) as unknown as Vector,d=dot(center,normal);
  const projected=center.map((v,i)=>v-d*normal[i]) as unknown as Vector,l=length(projected);
  if(l<1e-14)return ends;
  const closest=projected.map(v=>v/l) as unknown as Vector;
  // Projection onto the great circle counts only if it lies on the actual
  // short boundary segment, not the extension of that segment elsewhere.
  return angle(a,closest)+angle(closest,b)<=angle(a,b)+1e-9?Math.min(ends,angle(center,closest)):ends;
}
/** Minimum great-circle distance to generalized source geometry, including polygon holes. */
export function countyDistanceKm(terc:string,lat:number,lon:number):number|null{
  const county=byId.get(terc);if(!county||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
  const polygons=decoded(county),point:Coordinate=[lon,lat];
  if(inPolygons(point,polygons,p=>p))return 0;
  const center=sphere(point);let distance=Math.PI;
  for(const polygon of polygons)for(const ring of polygon){
    let previous=sphere(ring[ring.length-1]);
    for(const coordinate of ring){const next=sphere(coordinate);distance=Math.min(distance,segmentDistance(center,previous,next));previous=next;}
  }
  return distance*EARTH_KM;
}
/** Actual circle/area intersection, not a county seat or buyer location test.
 * Boundaries are simplified by 100 m; worksite radius continues to use source coordinates. */
export function countiesIntersectingRadius(lat:number,lon:number,radius:number):CountyArea[]{
  if(![lat,lon,radius].every(Number.isFinite)||Math.abs(lat)>80||Math.abs(lon)>180||radius<1||radius>150)return [];
  const a=radius/EARTH_KM,latSpan=a/RAD;
  // Geographic bounding box strictly contains the geodesic circle in this latitude range.
  const lonSpan=Math.asin(Math.sin(a)/Math.cos(lat*RAD))/RAD;
  const bounds=[(lon-lonSpan)*SCALE,(lat-latSpan)*SCALE,(lon+lonSpan)*SCALE,(lat+latSpan)*SCALE];
  return counties.flatMap(county=>{
    if(!overlaps(bounds,county[2]))return [];
    const distance=countyDistanceKm(county[0],lat,lon);
    if(distance==null||distance>radius)return [];
    return [{terc:county[0],name:county[1],color:colors.get(county[0])!,distanceKm:distance}];
  }).sort((a,b)=>a.distanceKm-b.distanceKm||a.terc.localeCompare(b.terc));
}
/** Keep projection identical to the map/markers, recompute only on map view change. */
export function projectCountyAreas(areas:readonly CountyArea[],view:MapView):CountyMapArea[]{
  return areas.flatMap(area=>{
    const county=byId.get(area.terc);if(!county)return [];
    const [minX,minY,maxX,maxY]=county[2];
    const a=mapProjection({lon:minX/SCALE,lat:minY/SCALE},view),b=mapProjection({lon:maxX/SCALE,lat:maxY/SCALE},view);
    if(Math.max(a.x,b.x)<-3||Math.min(a.x,b.x)>MAP_WIDTH+3||Math.max(a.y,b.y)<-3||Math.min(a.y,b.y)>MAP_HEIGHT+3)return [];
    const polygons=decoded(county).map(polygon=>polygon.map(ring=>ring.map(([lon,lat])=>mapProjection({lon,lat},view))));
    const path=polygons.flatMap(polygon=>polygon.map(ring=>ring.map((point,index)=>`${index===0?"M":"L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join("")+"Z")).join("");
    return [{...area,path,polygons}];
  });
}
export function countyAtMapPixel(areas:readonly CountyMapArea[],point:MapPixel):string|null{
  return areas.find(area=>inPolygons([point.x,point.y],area.polygons,p=>[p.x,p.y]))?.terc??null;
}
export const COUNTY_AREA_COUNT=counties.length;
