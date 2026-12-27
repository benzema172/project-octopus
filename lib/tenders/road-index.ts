import {distanceKm} from './policy';
/** Fixed public Wągrowiec origin; no provider request or invented connector. */
export const ROAD_ORIGIN={lat:52.808,lon:17.199} as const;
export const ROAD_VERSION='osm-2026-12-01-car-v1';
export const MAX_ROAD_SNAP_M=300;
export type RoadPoint=readonly [number,number,number,number,number]; // latE5,lonE5,road metres,travel seconds,OSM node id
export type RoadManifest={version:string;origin:number[];originNode:number;originRoad:number[];originSnapM:number;graphRadiusKm:number;sampleRadiusKm:number;rows:number;graphNodes:number;graphEdges:number;reachableNodes:number;restrictionNodes:number;unsupportedRestrictionsOmitted:number;source:{region:string;sha256:string;bytes:number;timestamp:string}[];parts:{name:string;rows:number;sha256:string}[]};
export type RoadIndex={manifest:RoadManifest;grid:Map<string,RoadPoint[]>};
const key=(a:number,b:number)=>`${a}:${b}`;
const cell=(lat:number,lon:number)=>[Math.floor(lat/.004),Math.floor(lon/.006)] as const;
export function validRoadManifest(m:RoadManifest){return m.version===ROAD_VERSION&&m.origin[0]===ROAD_ORIGIN.lat&&m.origin[1]===ROAD_ORIGIN.lon&&m.sampleRadiusKm===61&&m.graphRadiusKm===85&&Number.isInteger(m.originSnapM)&&m.originSnapM>=0&&m.originSnapM<=250&&m.rows>0&&m.rows<=100000&&m.parts.length>0&&m.parts.length<=100&&m.parts.reduce((n,p)=>n+p.rows,0)===m.rows&&new Set(m.parts.map(p=>p.name)).size===m.parts.length&&m.parts.every(p=>/^points-\d{2}\.json$/.test(p.name)&&Number.isInteger(p.rows)&&p.rows>0&&p.rows<=1250&&/^[a-f0-9]{64}$/.test(p.sha256));}
export function buildRoadIndex(manifest:RoadManifest,rows:readonly unknown[]):RoadIndex{
 if(!validRoadManifest(manifest)||rows.length!==manifest.rows)throw Error('Nieprawidłowa wersja indeksu dróg.');
 const grid=new Map<string,RoadPoint[]>(),ids=new Set<number>();
 for(const row of rows){
  if(!Array.isArray(row)||row.length!==5||!row.every(Number.isSafeInteger))throw Error('Uszkodzony punkt indeksu dróg.');
  const [a,b,d,t,id]=row as unknown as RoadPoint;
  if(a<5100000||a>5500000||b<1500000||b>2000000||d<0||d>400000||t<0||t>60000||id<=0||ids.has(id)||distanceKm(ROAD_ORIGIN.lat,ROAD_ORIGIN.lon,a/100000,b/100000)>61.01||d+manifest.originSnapM+8<distanceKm(ROAD_ORIGIN.lat,ROAD_ORIGIN.lon,a/100000,b/100000)*1000||t*110/3.6+45<d)throw Error('Niespójny punkt indeksu dróg.');
  ids.add(id);const k=key(...cell(a/100000,b/100000));const points=grid.get(k)??[];points.push([a,b,d,t,id]);grid.set(k,points);
 }
 return {manifest,grid};
}
export type RoadEstimate={km:number;minutes:number;destinationSnapM:number;originSnapM:number;nodeId:number;roadLat:number;roadLon:number};
export function roadEstimate(index:RoadIndex,lat:number,lon:number):RoadEstimate|null{
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||distanceKm(ROAD_ORIGIN.lat,ROAD_ORIGIN.lon,lat,lon)>60)return null;
 const [a,b]=cell(lat,lon);let point:RoadPoint|undefined,best=Infinity;
 for(let x=a-2;x<=a+2;x++)for(let y=b-2;y<=b+2;y++)for(const p of index.grid.get(key(x,y))??[]){
  // Use unrounded haversine for the link cap; distanceKm elsewhere rounds to 10 m.
  const rad=Math.PI/180,h=Math.sin((p[0]/100000-lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(p[0]/100000*rad)*Math.sin((p[1]/100000-lon)*rad/2)**2;
  const metres=12742000*Math.asin(Math.sqrt(Math.min(1,h)));
  if(metres<best||(metres===best&&p[4]<(point?.[4]??Infinity))){best=metres;point=p;}
 }
 if(!point||best>MAX_ROAD_SNAP_M)return null;
 return {km:Math.round(point[2]/100)/10,minutes:Math.ceil(point[3]/60),destinationSnapM:Math.ceil(best),originSnapM:index.manifest.originSnapM,nodeId:point[4],roadLat:point[0]/100000,roadLon:point[1]/100000};
}
/** Only static, same-origin public data; never send case ids or coordinates. */
export async function fetchRoadIndex(manifest:RoadManifest,signal:AbortSignal):Promise<RoadIndex>{
 if(!validRoadManifest(manifest))throw Error('Nieprawidłowa wersja indeksu dróg.');
 const rows:unknown[]=[];let total=0;
 for(let i=0;i<manifest.parts.length;i+=4){
  const parts=await Promise.all(manifest.parts.slice(i,i+4).map(async part=>{
   const response=await fetch('/tender-road-v1/'+part.name,{signal,credentials:'omit',cache:'force-cache',redirect:'error'});if(!response.ok)throw Error('Nie udało się wczytać lokalnych danych dróg.');
   const raw=await response.arrayBuffer();if(raw.byteLength>90000)throw Error('Przekroczony limit fragmentu dróg.');
   const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');if(sha!==part.sha256)throw Error('Niezgodna suma kontrolna danych dróg.');
   const data:unknown=JSON.parse(new TextDecoder().decode(raw));if(!Array.isArray(data)||data.length!==part.rows)throw Error('Nieprawidłowa liczba punktów dróg.');return {data,size:raw.byteLength};
  }));
  for(const p of parts){total+=p.size;if(total>4500000)throw Error('Przekroczony limit indeksu dróg.');rows.push(...p.data);}
 }
 return buildRoadIndex(manifest,rows);
}
