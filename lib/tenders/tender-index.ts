import {parseExclusionQuery,type ExclusionQuery} from "./exclusions";
import {normalizeCpvFilter,WADIUM_FILTERS,type WadiumFilter} from "./saved-filters";
import {createHash} from "node:crypto";
import {defaults,tenderStatuses,MAX_RADIUS_KM} from "./policy";

export const INDEX_PHASES=["all","active","participating","notParticipating",...tenderStatuses] as const;
export const INDEX_DEADLINES=["all","open","expired","unknown"] as const;
export const INDEX_LOCATIONS=["all","local","inside","borderline","mixed","unknown","outside","partial","multi"] as const;
type PhaseFilter=typeof INDEX_PHASES[number];
type DeadlineFilter=typeof INDEX_DEADLINES[number];
type LocationFilter=typeof INDEX_LOCATIONS[number];
type Geometry={center_lat?:number|null;center_lon?:number|null;radius_km?:number|null};
export type IndexFormat="index"|"map";
export type IndexQuery={format:IndexFormat;phase:PhaseFilter;deadline:DeadlineFilter;location:LocationFilter;q:string;cpv:string;wadium:WadiumFilter;exclusions:ExclusionQuery|null;radius:number;lat:number;lon:number;limit:number;workspaceId:string;asOf:string;afterCreated:string|null;afterId:string|null;fingerprint:string};
export type IndexCounts={phaseCounts:Record<string,number>;locationCounts:Record<string,number>;worksiteSubsetCounts:{partial:number;multi:number};deadlineCounts:Record<string,number>;total:number;workspaceTotal:number;mapTotal:number};
type Cursor={v:1;scope:string;asOf:string;created:string;id:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso=(s:unknown):s is string=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));
export class TenderIndexInputError extends Error {}
function option<T extends string>(raw:string|null,values:readonly T[],fallback:T,label:string):T{
  if(raw===null)return fallback;
  if((values as readonly string[]).includes(raw))return raw as T;
  throw new TenderIndexInputError(`Nieprawidłowy filtr: ${label}.`);
}
function number(raw:string|null,min:number,max:number,fallback:number,label:string,integer=false){
 if(raw===null)return fallback;
 if(!/^\d+(?:\.\d+)?$/.test(raw))throw new TenderIndexInputError(`Nieprawidłowa wartość: ${label}.`);
 const n=Number(raw);
 if(!Number.isFinite(n)||n<min||n>max||integer&&!Number.isInteger(n))throw new TenderIndexInputError(`Nieprawidłowa wartość: ${label}.`);
 return n;
}
export function parseIndexQuery(params:URLSearchParams,workspaceId:string,profile:Geometry,now=new Date()):IndexQuery{
 for(const key of ["format","workspaceId","phase","deadline","location","q","radius","limit","cursor","cpv","wadium","exclusions"]){
  if(params.getAll(key).length>1)throw new TenderIndexInputError("Powtórzony parametr listy.");
 }
 const format=option(params.get("format"),["index","map"] as const,"index","widok");
 const phase=option(params.get("phase"),INDEX_PHASES,"active","etap");
 const deadline=option(params.get("deadline"),INDEX_DEADLINES,"open","termin");
 const location=option(params.get("location"),INDEX_LOCATIONS,"local","miejsce");
 const q=(params.get("q")??"").trim();
 if(q.length>100||/[\u0000-\u001f]/u.test(q))throw new TenderIndexInputError("Wpisz maksymalnie 100 znaków wyszukiwania.");
 const cpv=normalizeCpvFilter(params.get("cpv")??"");
 if(cpv===null)throw new TenderIndexInputError("Nieprawidłowy kod CPV.");
 const wadium=option(params.get("wadium"),Object.keys(WADIUM_FILTERS) as WadiumFilter[],"all","wadium");
 const rawExclusion=params.get("exclusions");let exclusions:ExclusionQuery|null=null;
 if(rawExclusion!==null){try{if(rawExclusion.length>1600)throw Error();exclusions=parseExclusionQuery(JSON.parse(rawExclusion));if(!exclusions)throw Error();}catch{throw new TenderIndexInputError("Nieprawidłowe wykluczenia.");}}
 const initialRadius=Number(profile.radius_km??defaults.radius_km);
 const radius=number(params.get("radius"),1,MAX_RADIUS_KM,Math.max(1,Math.min(MAX_RADIUS_KM,initialRadius)),"promień");
 const lat=Number(profile.center_lat??defaults.center_lat),lon=Number(profile.center_lon??defaults.center_lon);
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw new TenderIndexInputError("Nieprawidłowy środek profilu.");
 const limit=number(params.get("limit"),1,format==="map"?250:100,format==="map"?250:30,"liczba wyników",true);
 const fingerprint=createHash("sha256").update(JSON.stringify([workspaceId,format,phase,deadline,location,q,radius,lat,lon,limit,...(cpv||wadium!=="all"?[cpv,wadium]:[]),...(exclusions?[exclusions]:[])])).digest("hex");
 let asOf=now.toISOString(),afterCreated:string|null=null,afterId:string|null=null;
 const raw=params.get("cursor");
 if(raw!==null){
  if(format==="map"||raw.length>600||!/^[A-Za-z0-9_-]+$/.test(raw))throw new TenderIndexInputError("Nieprawidłowa strona listy.");
  try{
   const c=JSON.parse(Buffer.from(raw,"base64url").toString("utf8")) as Cursor;
   if(c.v!==1||c.scope!==fingerprint||!iso(c.asOf)||!iso(c.created)||!uuid.test(c.id)||Date.parse(c.asOf)>now.getTime()+1000||now.getTime()-Date.parse(c.asOf)>3600000||Date.parse(c.created)>Date.parse(c.asOf))throw new Error();
   asOf=c.asOf;afterCreated=c.created;afterId=c.id;
  }catch{throw new TenderIndexInputError("Filtry lub dane strony uległy zmianie. Zacznij listę od początku.");}
 }
 return {format,phase,deadline,location,q,cpv,wadium,exclusions,radius,lat,lon,limit,workspaceId,asOf,afterCreated,afterId,fingerprint};
}
export function indexCursor(query:IndexQuery,row:{created_at:string;id:string}){
 const c:Cursor={v:1,scope:query.fingerprint,asOf:query.asOf,created:row.created_at,id:row.id};
 return Buffer.from(JSON.stringify(c),"utf8").toString("base64url");
}
export function indexRpcArgs(q:IndexQuery){
 return {p_workspace:q.workspaceId,p_phase:q.phase,p_deadline:q.deadline,p_location:q.location,p_query:q.q,p_lat:q.lat,p_lon:q.lon,p_radius:q.radius,p_as_of:q.asOf,p_limit:q.limit,p_after_created:q.afterCreated,p_after_id:q.afterId,p_map:q.format==="map"};
}

export function advancedIndex(q:IndexQuery){return Boolean(q.cpv||q.wadium!=="all");}
export function advancedIndexRpcArgs(q:IndexQuery){return {...indexRpcArgs(q),p_cpv:q.cpv,p_wadium:q.wadium};}

export function excludedIndexRpcArgs(q:IndexQuery){return {...advancedIndexRpcArgs(q),p_exclusions:q.exclusions};}
