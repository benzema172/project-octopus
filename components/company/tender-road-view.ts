import {ROAD_ORIGIN,roadEstimate,type RoadIndex,type RoadEstimate} from '../../lib/tenders/road-index';
import {distanceKm} from '../../lib/tenders/policy';
import {pointLocation,tenderMapSites,type TenderCoordinates} from './tender-loop-view';
export type RoadCase=TenderCoordinates&{id:string;title:string};
export type RoadProfile={center_lat:number|null;center_lon:number|null;radius_km:number};
export type RoadCandidate={tenderId:string;key:string;title:string;label:string;lat:number;lon:number;accuracy:number;source:string};
export function roadCandidates(cases:readonly RoadCase[],profile:RoadProfile){
 const candidates:RoadCandidate[]=[];let skipped=0;let capped=0;
 if(profile.center_lat===null||profile.center_lon===null||!Number.isFinite(profile.center_lat)||!Number.isFinite(profile.center_lon)||distanceKm(ROAD_ORIGIN.lat,ROAD_ORIGIN.lon,profile.center_lat,profile.center_lon)>.25)return {candidates,skipped:cases.length,capped,wrongCenter:true};
 for(const c of cases){
  if(c.location_review_status==='area'){skipped++;continue;}
  const sites=tenderMapSites(c);if(!sites.length){skipped++;continue;}
  for(const site of sites){
   const source=site.source??site.registry,accuracy=site.location_accuracy_km;
   if(!source?.trim()||!site.label.trim()||typeof accuracy!=='number'||!Number.isFinite(accuracy)||accuracy<0||(site.legacy&&c.location_review_status!=='located')||pointLocation(site,{...profile,radius_km:Math.min(60,profile.radius_km)}).bucket!=='inside'||distanceKm(ROAD_ORIGIN.lat,ROAD_ORIGIN.lon,site.latitude,site.longitude)+accuracy>60){skipped++;continue;}
   if(candidates.length>=120){capped++;continue;}
   candidates.push({tenderId:c.id,key:site.key,title:c.title,label:site.label,lat:site.latitude,lon:site.longitude,accuracy,source});
  }
 }
 return {candidates,skipped,capped,wrongCenter:false};
}
export type RoadComparison=RoadCandidate&{estimate:RoadEstimate|null};
export function compareRoadSites(candidates:readonly RoadCandidate[],index:RoadIndex,order:'time'|'distance'){
 return candidates.map(c=>({...c,estimate:roadEstimate(index,c.lat,c.lon)})).sort((a,b)=>{if(!a.estimate||!b.estimate)return a.estimate?-1:b.estimate?1:a.key.localeCompare(b.key);return (order==='time'?a.estimate.minutes-b.estimate.minutes:a.estimate.km-b.estimate.km)||a.key.localeCompare(b.key);});
}
