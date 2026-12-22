/** Shared small JSON contract for multiple actual worksite points. No buyer
 * coordinates, synthetic centroids, or implication that a partial list is
 * complete. Points represent official PRNG/PRG address/locality evidence.
 */
import {distanceKm,tenderScanDistance} from "./policy";
export const MAX_WORKSITE_POINTS=16;
export type WorksitePoint={label:string;latitude:number;longitude:number;accuracy_km:number;simc:string;registry:string;source:string};
export type WorksiteSet={completeness:"complete"|"partial";expected_count:number|null;points:WorksitePoint[];unresolved:string[]};
export type WorksiteRange="all_inside"|"all_outside"|"mixed"|"borderline"|"unknown";
type PointRange={simc:string;label:string;distance_km:number;range:ReturnType<typeof tenderScanDistance>};
const obj=(is:unknown):Record<string,unknown>|null=>typeof is==="object"&&is!==null&&!Array.isArray(is)?is as Record<string,unknown>:null;
const bounded=(s:unknown,n:number):s is string=>typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=n;
const numberBetween=(n:unknown,min:number,max:number):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=min&&n<=max;
const key=(p:WorksitePoint)=>p.simc;
export function parseWorksiteSet(raw:unknown):WorksiteSet|null{
 const s=obj(raw);if(!s||Object.keys(s).length!==4||!["complete","partial"].includes(String(s.completeness))||!(s.expected_count===null||Number.isInteger(s.expected_count)&&numberBetween(s.expected_count,2,MAX_WORKSITE_POINTS))||!Array.isArray(s.points)||s.points.length>MAX_WORKSITE_POINTS||!Array.isArray(s.unresolved)||s.unresolved.length>MAX_WORKSITE_POINTS)return null;
 const points:WorksitePoint[]=[];
 for(const rawPoint of s.points){
  const p=obj(rawPoint);if(!p||Object.keys(p).length!==7||!bounded(p.label,250)||!numberBetween(p.latitude,49,55)||!numberBetween(p.longitude,14,25)||!numberBetween(p.accuracy_km,0.1,50)||!bounded(p.simc,7)||!/^\d{7}$/.test(p.simc)||!bounded(p.registry,200)||!/^GUGiK (?:PRNG|UUG \/ PRG)\b/.test(p.registry)||!bounded(p.source,350))return null;
  points.push(p as WorksitePoint);
 }
 if(new Set(points.map(key)).size!==points.length||!s.unresolved.every(x=>bounded(x,250))||new Set(s.unresolved).size!==s.unresolved.length)return null;
 const unresolved=s.unresolved as string[];
 if(points.length+unresolved.length<1||points.length+unresolved.length>MAX_WORKSITE_POINTS||s.expected_count!==null&&s.expected_count!==points.length+unresolved.length)return null;
 if(s.completeness==="complete"&&(unresolved.length!==0||s.expected_count!==points.length||points.length<2))return null;
 if(s.completeness==="partial"&&s.expected_count!==null&&unresolved.length===0)return null;
 return {completeness:s.completeness as WorksiteSet["completeness"],expected_count:s.expected_count as number|null,points,unresolved};
}
export function makeWorksiteSet(points:WorksitePoint[],unresolved:string[],completeEvidence:boolean):WorksiteSet|null{
 const uniquePoints=[...new Map(points.map(p=>[key(p),p])).values()],uniqueUnknown=[...new Set(unresolved.map(s=>s.trim().slice(0,250)).filter(Boolean))];
 const truncated=uniquePoints.length+uniqueUnknown.length>MAX_WORKSITE_POINTS;
 const slots=truncated?MAX_WORKSITE_POINTS-1:MAX_WORKSITE_POINTS;
 const kept=uniquePoints.slice(0,slots);
 const pending=uniqueUnknown.slice(0,Math.max(0,slots-kept.length));
 if(truncated)pending.push("Lista przekracza limit 16 miejsc; wymaga pełnej weryfikacji dokumentacji.");
 const complete=completeEvidence&&!truncated&&!pending.length&&kept.length>=2;
 const expected=complete?kept.length:completeEvidence&&!truncated&&pending.length>0&&kept.length+pending.length>=2?kept.length+pending.length:null;
 return parseWorksiteSet({completeness:complete?"complete":"partial",expected_count:expected,points:kept,unresolved:pending});
}
export function worksiteRanges(raw:unknown,settings:{center_lat:number;center_lon:number;radius_km:number}):{worksite_set:WorksiteSet|null;worksite_range:WorksiteRange;worksite_point_ranges:PointRange[]}{
 const worksite_set=parseWorksiteSet(raw);
 if(!worksite_set)return {worksite_set:null,worksite_range:"unknown",worksite_point_ranges:[]};
 const ranges:PointRange[]=worksite_set.points.map(p=>{
   const distance=distanceKm(settings.center_lat,settings.center_lon,p.latitude,p.longitude);
   return {simc:p.simc,label:p.label,distance_km:distance,range:Number.isFinite(distance)?tenderScanDistance(distance,settings.radius_km,p.accuracy_km):"unknown" as const};
 });
 const found=new Set(ranges.map(r=>r.range));let worksite_range:WorksiteRange="unknown";
 if(worksite_set.completeness==="complete"&&!found.has("unknown")){
   if(found.has("inside")&&found.has("outside"))worksite_range="mixed";
   else if(found.has("borderline"))worksite_range="borderline";
   else if(found.size===1&&found.has("inside"))worksite_range="all_inside";
   else if(found.size===1&&found.has("outside"))worksite_range="all_outside";
 }
 return {worksite_set,worksite_range,worksite_point_ranges:ranges};
}

/** Keep already verified sites intact when a later incomplete source is read. */
export function worksiteSetImproves(previous:unknown,incoming:unknown):boolean{
 const next=parseWorksiteSet(incoming);if(!next)return false;
 const old=parseWorksiteSet(previous);if(!old)return true;
 const oldSites=new Set(old.points.map(key)),newSites=new Set(next.points.map(key));
 if([...oldSites].some(id=>!newSites.has(id)))return false;
 if(old.completeness==="complete")return next.completeness==="complete"&&newSites.size>oldSites.size;
 return next.completeness==="complete"||next.points.length>old.points.length;
}
