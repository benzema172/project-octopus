/** Single authorized transport from the read-only CSV adapter to the isolated
 * public cache. Daily/optional hourly dispatch, always after a DB claim. Explicitly
 * typed RPC wrapper avoids any case mutation or workspace identifier.
 */
import {fetchOpenNexusHourly,type OpenNexusNotice,type OpenNexusResult} from "./open-nexus-hourly";
export type CaptureClaim={state:"disabled"|"duplicate";status?:string}|{state:"claimed";windowStart:string;windowEnd:string;token:string;previousWindowStart?:string|null;now:string};
export type CacheNotice={external_id:string;source_url:string;title:string;buyer:string;procedure_start_at:string;offer_deadline:string;location_review_status:NonNullable<OpenNexusNotice["location_review_status"]>;has_complex_worksites:boolean;work_location?:string;latitude?:number;longitude?:number;location_accuracy_km?:number;location_review_source?:string;location_simc?:string};
export type CaptureFinish={p_window_start:string;p_token:string;p_status:"ok"|"partial"|"error";p_freshness:OpenNexusResult["coverage"]["freshness"];p_source_modified_at:string|null;p_row_count:number;p_rejected:number;p_duplicates:number;p_notices:CacheNotice[]};
export type CaptureRpc={claim:()=>Promise<CaptureClaim>;finish:(p:CaptureFinish)=>Promise<{state:"finished"|"duplicate"|"abandoned"|"not_claimed"|"cancelled";status?:string;accepted?:number}>};
export function projectOpenNexusCacheNotice(n:OpenNexusNotice):CacheNotice{
 const evidence=/^(tytuł ogłoszenia|opis przedmiotu zamówienia|miejsce wskazane w ogłoszeniu)(?: \+ GUGiK PRNG, SIMC (\d{7}))?$/.exec(n.location_review_source??"");
 const simc=/^GUGiK PRNG [0-9-]+; SIMC (\d{7})$/.exec(n.location_registry??"")?.[1];
 const has_complex_worksites=Boolean(n.worksite_set)||n.location_review_status==="multi_site"||n.location_review_status==="area";
 const confirmed=!has_complex_worksites&&n.location_review_status==="located"&&evidence?.[2]===simc&&Boolean(simc)&&typeof n.latitude==="number"&&typeof n.longitude==="number"&&typeof n.location_accuracy_km==="number";
 return {external_id:n.external_id,source_url:n.source_url,title:n.title,buyer:n.buyer,procedure_start_at:n.procedure_start_at,offer_deadline:n.offer_deadline??"",location_review_status:confirmed?"located":n.location_review_status==="located"?"pending":n.location_review_status??"missing",has_complex_worksites,
   ...(evidence&&{location_review_source:evidence[1]}),...(confirmed&&{work_location:n.work_location,latitude:n.latitude,longitude:n.longitude,location_accuracy_km:n.location_accuracy_km,location_simc:simc})};
}
export async function captureOpenNexusHour(rpc:CaptureRpc,options:{authorized:boolean;fetchImpl?:typeof fetch}){
 if(!options.authorized)return {state:"disabled" as const};
 const claimed=await rpc.claim();if(claimed.state!=="claimed")return claimed;
 // Check the claim is a single completed UTC hour; only this reservation may
 // dispatch the provider request. A later worker must not retry a claimed hour.
 const start=Date.parse(claimed.windowStart),end=Date.parse(claimed.windowEnd),now=new Date(claimed.now);
 if(!Number.isFinite(start)||start%3600000!==0||end-start!==3600000||Math.floor(now.valueOf()/3600000)*3600000!==end||!claimed.token)throw new Error("Niezgodna rezerwacja okna CSV");
 const result=await fetchOpenNexusHourly({enabled:true,now,previousWindowStart:claimed.previousWindowStart,fetchImpl:options.fetchImpl});
 if(Date.parse(result.coverage.windowStart)!==start||Date.parse(result.coverage.windowEnd)!==end)throw new Error("Niezgodne okno wyniku CSV");
 const p:CaptureFinish={p_window_start:claimed.windowStart,p_token:claimed.token,p_status:result.status==="disabled"?"error":result.status,p_freshness:result.coverage.freshness,p_source_modified_at:result.coverage.sourceModifiedAt,p_row_count:result.counts.rows,p_rejected:result.counts.rejected,p_duplicates:result.counts.duplicates,p_notices:result.notices.map(projectOpenNexusCacheNotice)};
 // No retry on RPC failure: the reserved hour remains running/abandoned in
 // coverage rather than dispatching another CSV request or inventing success.
 return rpc.finish(p);
}
