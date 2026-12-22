/** Web Mercator preview, with the actual geodesic distance ring on a sphere. */
const EARTH_KM=6371;
const RAD=Math.PI/180;
const SIZE=256;
export const MAP_WIDTH=640, MAP_HEIGHT=360;
// Indicative fallback labels from the same public geographic coordinates
// used by the scanner plus the live GUGiK UUG Łekno record.
const LOCAL_LABELS=[["Wągrowiec",52.803011,17.204861],["Poznań",52.410000,16.976611],
  ["Gniezno",52.541414,17.588831],["Chodzież",52.990431,16.912011],
  ["Oborniki",52.652469,16.841869],["Skoki",52.675211,17.157489],
  ["Łekno",52.8432653953237,17.309245570259],["Kalisz",51.751331,18.133981]] as const;
function pixel(lat:number,lon:number,zoom:number){
  const world=SIZE*2**zoom;
  const phi=Math.max(-85.05112878,Math.min(85.05112878,lat))*RAD;
  return {x:(lon+180)/360*world,y:(1-Math.asinh(Math.tan(phi))/Math.PI)/2*world};
}
export function radiusPoint(lat:number,lon:number,distance:number,bearing:number){
  const a=lat*RAD,b=bearing*RAD,delta=distance/EARTH_KM;
  const c=Math.asin(Math.sin(a)*Math.cos(delta)+Math.cos(a)*Math.sin(delta)*Math.cos(b));
  const d=lon*RAD+Math.atan2(Math.sin(b)*Math.sin(delta)*Math.cos(a),Math.cos(delta)-Math.sin(a)*Math.sin(c));
  return {lat:c/RAD,lon:d/RAD};
}
export function radiusMap(lat:number,lon:number,radius:number){
  if(![lat,lon,radius].every(Number.isFinite)||Math.abs(lat)>80||Math.abs(lon)>180||radius<1||radius>150)return null;
  const points=Array.from({length:73},(_,index)=>radiusPoint(lat,lon,radius,index*5));
  let zoom=14;
  for(;zoom>1;zoom--){
    const center=pixel(lat,lon,zoom);
    if(points.every(p=>{
      const projected=pixel(p.lat,p.lon,zoom);
      return Math.abs(projected.x-center.x)<MAP_WIDTH*.43&&Math.abs(projected.y-center.y)<MAP_HEIGHT*.40;
    }))break;
  }
  const center=pixel(lat,lon,zoom);
  const left=center.x-MAP_WIDTH/2,top=center.y-MAP_HEIGHT/2;
  const worldTiles=2**zoom, tiles=[];
  for(let y=Math.floor(top/SIZE);y<=Math.floor((top+MAP_HEIGHT-1)/SIZE);y++){
    if(y<0||y>=worldTiles)continue;
    for(let x=Math.floor(left/SIZE);x<=Math.floor((left+MAP_WIDTH-1)/SIZE);x++){
      const wrapped=((x%worldTiles)+worldTiles)%worldTiles;
      tiles.push({key:`${zoom}/${x}/${y}`,url:`https://tile.openstreetmap.org/${zoom}/${wrapped}/${y}.png`,x:x*SIZE-left,y:y*SIZE-top});
    }
  }
  const ring=points.map(p=>{const v=pixel(p.lat,p.lon,zoom);return `${(v.x-left).toFixed(2)},${(v.y-top).toFixed(2)}`;}).join(" ");
  const labels:Array<{name:string;x:number;y:number}>=[];
  for(const [name,latitude,longitude] of LOCAL_LABELS){
    const value=pixel(latitude,longitude,zoom),x=value.x-left,y=value.y-top;
    if(x<25||x>MAP_WIDTH-65||y<30||y>MAP_HEIGHT-30||labels.some(p=>Math.abs(p.x-x)<72&&Math.abs(p.y-y)<20))continue;
    labels.push({name,x,y});
  }
  return {zoom,ring,tiles,labels};
}
