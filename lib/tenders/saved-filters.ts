import {tenderStatuses} from "./policy";
export const SAVED_FILTER_PHASES=["all","active","participating","notParticipating",...tenderStatuses] as const;
export const SAVED_FILTER_DEADLINES=["all","open","expired","unknown"] as const;
export const SAVED_FILTER_LOCATIONS=["all","local","inside","borderline","mixed","unknown","outside","partial","multi"] as const;
export const WADIUM_FILTERS={all:"Dowolne",confirmed_no:"Brak wadium — dowód BZP",zero:"Zapisane 0 zł",positive:"Zapisane > 0 zł",unknown:"Kwota nieustalona"} as const;
export type WadiumFilter=keyof typeof WADIUM_FILTERS;
export type FavoriteCriteria={phase:string;deadline:typeof SAVED_FILTER_DEADLINES[number];location:typeof SAVED_FILTER_LOCATIONS[number];q:string;radius:number|null;cpv:string;wadium:WadiumFilter};
export type FavoriteFilter={id:string;name:string;criteria:FavoriteCriteria};
export const MAX_FAVORITE_FILTERS=12;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const safe=(x:unknown,max:number):x is string=>typeof x==="string"&&x.length<=max&&!/[\u0000-\u001f\u007f]/u.test(x);
const known=(xs:readonly string[],x:unknown):x is string=>typeof x==="string"&&xs.includes(x);
export function normalizeCpvFilter(value:unknown):string|null{
 if(typeof value!=="string")return null;
 const s=value.trim();
 if(s===""||s==="unknown")return s;
 // Exact eight digit stem; prefix 2–7 digits. Optional check digit is
 // stripped only on a full 8-digit code; it is not guessed or generated.
 return /^\d{2,8}$/.test(s)?s:/^\d{8}-\d$/.test(s)?s.slice(0,8):null;
}
export function normalizeOriginalCpv(raw:unknown):string[]|null{
 if(!Array.isArray(raw)||!raw.length||raw.length>80||raw.some(x=>typeof x!=="string"||!/^\d{8}(?:-\d)?$/.test(x)))return null;
 return [...new Set(raw.map(x=>x.slice(0,8)))].sort();
}
export function parseFavoriteCriteria(value:unknown):FavoriteCriteria|null{
 if(!object(value)||Object.keys(value).some(k=>!["phase","deadline","location","q","radius","cpv","wadium"].includes(k)))return null;
 const {phase,deadline,location,q,radius,cpv,wadium}=value;
 const code=normalizeCpvFilter(cpv);
 if(!known(SAVED_FILTER_PHASES,phase)||!known(SAVED_FILTER_DEADLINES,deadline)||!known(SAVED_FILTER_LOCATIONS,location)||!safe(q,100)||!(radius===null||typeof radius==="number"&&Number.isInteger(radius)&&radius>=1&&radius<=150)||code===null||typeof wadium!=="string"||!Object.hasOwn(WADIUM_FILTERS,wadium))return null;
 return {phase,deadline:deadline as FavoriteCriteria["deadline"],location:location as FavoriteCriteria["location"],q:q.trim(),radius,cpv:code,wadium:wadium as WadiumFilter};
}
export function parseFavoriteFilters(value:unknown):FavoriteFilter[]|null{
 if(!Array.isArray(value)||value.length>MAX_FAVORITE_FILTERS)return null;
 const result:FavoriteFilter[]=[];
 for(const raw of value){if(!object(raw)||Object.keys(raw).some(k=>!["id","name","criteria"].includes(k))||typeof raw.id!=="string"||!uuid.test(raw.id)||!safe(raw.name,60)||!raw.name.trim())return null;
 const criteria=parseFavoriteCriteria(raw.criteria);if(!criteria)return null;result.push({id:raw.id.toLowerCase(),name:raw.name.trim(),criteria});}
 const names=result.map(r=>r.name.toLocaleLowerCase("pl").normalize("NFKC").replace(/\s+/gu," "));
 return new Set(result.map(r=>r.id)).size===result.length&&new Set(names).size===names.length?result:null;
}
export function parseFavoriteState(raw:unknown){
 if(!object(raw)||!Number.isInteger(raw.revision)||Number(raw.revision)<0||Number(raw.revision)>2147483647)return null;
 const filters=parseFavoriteFilters(raw.filters);return filters?{revision:Number(raw.revision),filters}:null;
}
