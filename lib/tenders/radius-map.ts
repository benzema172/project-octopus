/** Interactive Web Mercator map with a geodesic search ring independent of the viewport. */
const EARTH_KM=6371;
const RAD=Math.PI/180;
const SIZE=256;
export const MAP_WIDTH=640, MAP_HEIGHT=360, MIN_MAP_ZOOM=2, MAX_MAP_ZOOM=17;
export const MAX_MERCATOR_LAT=85.05112878;
export type MapView={lat:number;lon:number;zoom:number};
export type MapCoordinate={lat:number;lon:number};
export type MapPixel={x:number;y:number};
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const wrapLon=(lon:number)=>((lon+180)%360+360)%360-180;
// Indicative fallback labels from public geographic coordinates.
const LOCAL_LABELS=[["Wągrowiec",52.803011,17.204861],["Poznań",52.410000,16.976611],
  ["Gniezno",52.541414,17.588831],["Chodzież",52.990431,16.912011],
  ["Oborniki",52.652469,16.841869],["Skoki",52.675211,17.157489],
  ["Łekno",52.8432653953237,17.309245570259],["Kalisz",51.751331,18.133981]] as const;
function pixel(lat:number,lon:number,zoom:number){
  const world=SIZE*2**zoom;
  const phi=clamp(lat,-MAX_MERCATOR_LAT,MAX_MERCATOR_LAT)*RAD;
  return {x:(lon+180)/360*world,y:(1-Math.asinh(Math.tan(phi))/Math.PI)/2*world};
}
function coord(x:number,y:number,zoom:number):MapCoordinate{
  const world=SIZE*2**zoom;
  return {lon:wrapLon(x/world*360-180),lat:Math.atan(Math.sinh(Math.PI*(1-2*clamp(y,0,world)/world)))/RAD};
}
export function normalizeMapView(view:MapView):MapView{
  return {lat:clamp(view.lat,-MAX_MERCATOR_LAT,MAX_MERCATOR_LAT),lon:wrapLon(view.lon),zoom:clamp(Math.round(view.zoom),MIN_MAP_ZOOM,MAX_MAP_ZOOM)};
}
export function mapProjection(location:MapCoordinate,view:MapView):MapPixel{
  const center=pixel(view.lat,view.lon,view.zoom);
  const marker=pixel(location.lat,location.lon,view.zoom);
  const world=SIZE*2**view.zoom;
  const dx=((marker.x-center.x+world*1.5)%world+world)%world-world/2;
  return {x:MAP_WIDTH/2+dx,y:MAP_HEIGHT/2+marker.y-center.y};
}
export function panMapView(view:MapView,dx:number,dy:number):MapView{
  const p=pixel(view.lat,view.lon,view.zoom);
  return normalizeMapView({...coord(p.x-dx,p.y-dy,view.zoom),zoom:view.zoom});
}
export function zoomMapView(view:MapView,zoom:number,anchor:MapPixel={x:MAP_WIDTH/2,y:MAP_HEIGHT/2}):MapView{
  const next=clamp(Math.round(zoom),MIN_MAP_ZOOM,MAX_MAP_ZOOM);
  if(next===view.zoom)return view;
  const p=pixel(view.lat,view.lon,view.zoom),factor=2**(next-view.zoom);
  const ax=anchor.x-MAP_WIDTH/2,ay=anchor.y-MAP_HEIGHT/2;
  return normalizeMapView({...coord((p.x+ax)*factor-ax,(p.y+ay)*factor-ay,next),zoom:next});
}
export function radiusPoint(lat:number,lon:number,distance:number,bearing:number){
  const a=lat*RAD,b=bearing*RAD,delta=distance/EARTH_KM;
  const c=Math.asin(Math.sin(a)*Math.cos(delta)+Math.cos(a)*Math.sin(delta)*Math.cos(b));
  const d=lon*RAD+Math.atan2(Math.sin(b)*Math.sin(delta)*Math.cos(a),Math.cos(delta)-Math.sin(a)*Math.sin(c));
  return {lat:c/RAD,lon:wrapLon(d/RAD)};
}
function ringPoints(lat:number,lon:number,radius:number){return Array.from({length:73},(_,index)=>radiusPoint(lat,lon,radius,index*5));}
export function fitRadiusView(lat:number,lon:number,radius:number):MapView{
  const points=ringPoints(lat,lon,radius);
  let zoom=14;
  for(;zoom>MIN_MAP_ZOOM;zoom--){
    const view={lat,lon,zoom};
    if(points.every(p=>{const projected=mapProjection(p,view);return Math.abs(projected.x-MAP_WIDTH/2)<MAP_WIDTH*.43&&Math.abs(projected.y-MAP_HEIGHT/2)<MAP_HEIGHT*.40;}))break;
  }
  return normalizeMapView({lat,lon,zoom});
}
/** Fit all valid supplied coordinates and the actual profile circle. The circle center never moves. */
export function fitMapLocations(lat:number,lon:number,radius:number,locations:MapCoordinate[]):MapView{
  const points=[...ringPoints(lat,lon,radius),...locations.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=MAX_MERCATOR_LAT&&Math.abs(p.lon)<=180)];
  const p0=pixel(lat,lon,0),absolute=points.map(p=>{const t=pixel(p.lat,p.lon,0);const dx=((t.x-p0.x+SIZE*1.5)%SIZE+SIZE)%SIZE-SIZE/2;return {x:p0.x+dx,y:t.y};});
  const minX=Math.min(...absolute.map(p=>p.x)),maxX=Math.max(...absolute.map(p=>p.x)),minY=Math.min(...absolute.map(p=>p.y)),maxY=Math.max(...absolute.map(p=>p.y));
  const center=coord((minX+maxX)/2,(minY+maxY)/2,0);
  const range=Math.max((maxX-minX)/(MAP_WIDTH*.86),(maxY-minY)/(MAP_HEIGHT*.80),2**-MAX_MAP_ZOOM);
  return normalizeMapView({...center,zoom:Math.floor(Math.log2(1/range))});
}
export function radiusMap(lat:number,lon:number,radius:number,viewport?:MapView){
  if(![lat,lon,radius].every(Number.isFinite)||Math.abs(lat)>80||Math.abs(lon)>180||radius<1||radius>150)return null;
  const view=viewport&&[viewport.lat,viewport.lon,viewport.zoom].every(Number.isFinite)?normalizeMapView(viewport):fitRadiusView(lat,lon,radius);
  const zoom=view.zoom,center=pixel(view.lat,view.lon,zoom);
  const left=center.x-MAP_WIDTH/2,top=center.y-MAP_HEIGHT/2;
  const worldTiles=2**zoom,tiles=[];
  for(let y=Math.floor(top/SIZE);y<=Math.floor((top+MAP_HEIGHT-1)/SIZE);y++){
    if(y<0||y>=worldTiles)continue;
    for(let x=Math.floor(left/SIZE);x<=Math.floor((left+MAP_WIDTH-1)/SIZE);x++){
      const wrapped=((x%worldTiles)+worldTiles)%worldTiles;
      tiles.push({key:`${zoom}/${x}/${y}`,url:`https://tile.openstreetmap.org/${zoom}/${wrapped}/${y}.png`,x:x*SIZE-left,y:y*SIZE-top});
    }
  }
  const ring=ringPoints(lat,lon,radius).map(p=>{const v=mapProjection(p,view);return `${v.x.toFixed(2)},${v.y.toFixed(2)}`;}).join(" ");
  const labels:Array<{name:string;x:number;y:number}>=[];
  for(const [name,latitude,longitude] of LOCAL_LABELS){
    const {x,y}=mapProjection({lat:latitude,lon:longitude},view);
    if(x<25||x>MAP_WIDTH-65||y<30||y>MAP_HEIGHT-30||labels.some(p=>Math.abs(p.x-x)<72&&Math.abs(p.y-y)<20))continue;
    labels.push({name,x,y});
  }
  return {zoom,ring,tiles,labels,origin:mapProjection({lat,lon},view),view};
}
