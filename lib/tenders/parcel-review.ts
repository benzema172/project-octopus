/** Disabled-by-default orchestration contract. No caller in the live scanner
 * until its separately persisted parcel state and CAS can be integrated. */
import {administrativeAreaMayOverlap,qualifiersFromTerc} from "./prng-registry";
import {distanceKm} from "./policy";
import {parseUldkParcel,uldkParcelUrl,validParcelCandidate,type ParcelCandidate,type ParcelResolution} from "./worksite-parcel";
import type {SearchCenter} from "./scanner";
export type ParcelReviewState={candidate:ParcelCandidate;attempts:number;next_at:string|null;status:"pending"|"matched"|"ambiguous"|"area"|"missing"|"provider_error"|"not_needed";reason:string;verified_id?:string};
export type ParcelCase={status:string;location_review_source?:string|null;latitude?:number|null;longitude?:number|null;location_accuracy_km?:number|null;location_review_status?:string|null;worksite_set?:unknown;location_review_address?:unknown;parcel_review:ParcelReviewState};
export type SharedGeoBudget={remaining:number;parcelRemaining:number;blocked:boolean};
export const initialParcelReview=(candidate:ParcelCandidate):ParcelReviewState=>({candidate,attempts:0,next_at:null,status:"pending",reason:"Oczekuje na ograniczoną weryfikację urzędowej działki."});
export function parcelNearActualScope(q:ParcelCandidate,s:SearchCenter){
 if(!validParcelCandidate(q))return false;
 const admin=q.kind==="id"?qualifiersFromTerc(q.id.slice(0,6)+q.id[7]):q.admin;
 return administrativeAreaMayOverlap(admin,r=>r[6]!==null&&r[7]!==null&&distanceKm(s.center_lat,s.center_lon,r[6],r[7])<=s.radius_km+(r[2]==="miasto"?10:5));
}
const validPoint=(x:ParcelCase)=>typeof x.latitude==="number"&&Number.isFinite(x.latitude)&&typeof x.longitude==="number"&&Number.isFinite(x.longitude)&&typeof x.location_accuracy_km==="number"&&Number.isFinite(x.location_accuracy_km)&&x.location_accuracy_km>=0;
export function shouldReviewParcel(row:ParcelCase,settings:SearchCenter,now:Date){
 const s=row.parcel_review;
 if(row.status!=="new"||row.location_review_source?.startsWith("ręczna ")||row.location_review_address||row.worksite_set||["area","multi_site"].includes(row.location_review_status??""))return false;
 if(validPoint(row)&&(row.location_accuracy_km!<=0.1||distanceKm(settings.center_lat,settings.center_lon,row.latitude!,row.longitude!)-row.location_accuracy_km!>settings.radius_km))return false;
 if(!validParcelCandidate(s.candidate)||!["pending","provider_error"].includes(s.status)||!Number.isInteger(s.attempts)||s.attempts<0||s.attempts>=6)return false;
 if(s.next_at&&(!Number.isFinite(Date.parse(s.next_at))||Date.parse(s.next_at)>now.valueOf()))return false;
 return parcelNearActualScope(s.candidate,settings);
}
type PointPatch={latitude:number;longitude:number;location_accuracy_km:number;work_location:string;location_review_status:"located";location_review_source:string;location_review_reason:string;location_registry:string};
export type ParcelReviewOutcome={attempted:boolean;state:ParcelReviewState;point?:PointPatch;priorPointPreserved:boolean;providerStatus?:number};
/** The caller must pass the same budget object used by other geocoders.
 * Counter is charged before I/O, so failures count. Only the server-controlled
 * ULDK URL is built; no redirect, max 3 seconds, 200 kB response limit. The
 * returned patch must be applied atomically by the existing workspace/row/
 * stage/timestamp/manual-source CAS; this function never writes to the DB. */
export async function reviewOneParcel(row:ParcelCase,settings:SearchCenter,now:Date,budget:SharedGeoBudget,fetchImpl:typeof fetch):Promise<ParcelReviewOutcome>{
 const priorPoint=validPoint(row),current=row.parcel_review;
 const noAttempt={attempted:false,state:current,priorPointPreserved:priorPoint};
 if(budget.blocked||!Number.isInteger(budget.remaining)||budget.remaining<=0||!Number.isInteger(budget.parcelRemaining)||budget.parcelRemaining<=0||budget.parcelRemaining>2||!shouldReviewParcel(row,settings,now))return noAttempt;
 const url=uldkParcelUrl(current.candidate);if(!url)return noAttempt;
 budget.remaining--;budget.parcelRemaining--;
 let result:ParcelResolution,providerStatus:number|undefined;
 try{
  const response=await fetchImpl(url,{headers:{Accept:"text/plain","User-Agent":"TenderLoop/1.3 (Project Octopus)"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(3000)});
  providerStatus=response.status;
  if([403,429].includes(response.status))budget.blocked=true;
  if(!response.ok){try{await response.body?.cancel()}catch{/* no retry */}result=parseUldkParcel(response.status,"",current.candidate);}
  else{
   const declared=Number(response.headers.get("content-length")??0);
   if(declared>200000){try{await response.body?.cancel()}catch{/* no retry */}result={status:"provider_error",reason:"Odpowiedź ULDK przekroczyła limit."};}
   else{
    // Bounded streaming, not an unbounded allocation from response.text().
    const reader=response.body?.getReader(),decoder=new TextDecoder();let size=0,body="";
    if(!reader)result={status:"provider_error",reason:"Pusta odpowiedź ULDK."};
    else try{
     while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>200000){await reader.cancel();throw new Error("response too large");}body+=decoder.decode(chunk.value,{stream:true});}
     body+=decoder.decode();result=parseUldkParcel(response.status,body,current.candidate);
    }finally{reader.releaseLock();}
   }
  }
 }catch{result={status:"provider_error",reason:"Urzędowy rejestr działek chwilowo niedostępny."};}
 const attempts=current.attempts+1;
 if(result.status==="located"){
  const state:ParcelReviewState={candidate:current.candidate,attempts,next_at:null,status:"matched",reason:result.location_review_reason,verified_id:result.id};
  // Existing more precise and manual points are protected; an equal or
  // worse envelope is not a geolocation upgrade.
  if(priorPoint&&result.location_accuracy_km>=row.location_accuracy_km!)return {attempted:true,state:{...state,status:"not_needed",reason:"Potwierdzono działkę, lecz istniejący punkt ma mniejszy lub równy bufor."},priorPointPreserved:true,providerStatus};
  const {latitude,longitude,location_accuracy_km,work_location,location_review_source,location_review_reason,location_registry}=result;
  return {attempted:true,state,priorPointPreserved:false,providerStatus,point:{latitude,longitude,location_accuracy_km,work_location,location_review_source,location_review_reason,location_registry,location_review_status:"located"}};
 }
 const retry=result.status==="provider_error"&&attempts<6;
 const state:ParcelReviewState={candidate:current.candidate,attempts,status:retry?"provider_error":result.status==="provider_error"?"missing":result.status,next_at:retry?new Date(now.valueOf()+Math.min(7*86400_000,6*3600_000*2**(attempts-1))).toISOString():null,reason:result.reason+(priorPoint?" Zachowano poprzednią zweryfikowaną miejscowość.":" Nie wyznaczono sztucznej pinezki.")};
 return {attempted:true,state,priorPointPreserved:priorPoint,providerStatus};
}
