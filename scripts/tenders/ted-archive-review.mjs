/** Offline-only report. Reuses production classifiers/PRNG without fetching a
 * provider, loading workspace secrets, or writing to the application. */
import {registerHooks} from "node:module";
import {existsSync,statSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {resolve,dirname,relative,isAbsolute} from "node:path";
const lib=fileURLToPath(new URL("../../lib/tenders/",import.meta.url));
const within=p=>{const rel=relative(lib,p);return rel!==""&&!rel.startsWith("..")&&!isAbsolute(rel);};
export async function loadProductionReview(){
 // Node 24 native type stripping; resolve only extensionless relative imports
 // inside this specific trusted TypeScript directory, never candidate content.
 const hook=registerHooks({resolve(spec,ctx,next){
  if(ctx.parentURL?.startsWith("file:")&&within(fileURLToPath(ctx.parentURL))&&spec.startsWith("./")){
   const p=resolve(dirname(fileURLToPath(ctx.parentURL)),spec);
   if(within(p))for(const f of [p+".ts",resolve(p,"index.ts")]){
    if(existsSync(f)&&statSync(f).isFile())return next(pathToFileURL(f).href,ctx);
   }
  }
  return next(spec,ctx);
 }});
 try{
  const [{extractWorksite},{classifyTenderIndustries,DEFAULT_TENDER_INDUSTRIES},{distanceKm,tenderScanDistance},{worksiteRanges},{wagrowiecSourceScope}]=await Promise.all([
   import("../../lib/tenders/worksite.ts"),import("../../lib/tenders/industries.ts"),import("../../lib/tenders/policy.ts"),import("../../lib/tenders/worksite-set.ts"),import("../../lib/tenders/wagrowiec-source-scope.ts")
  ]);
  const center={center_lat:52.808,center_lon:17.199,radius_km:60};
  return {nuts:wagrowiecSourceScope([center]).nuts,review(candidate){
   const industries=classifyTenderIndustries({title:candidate.title,cpv:candidate.cpv});
   const matchedIndustries=industries.filter(i=>DEFAULT_TENDER_INDUSTRIES.includes(i));
   const site=extractWorksite({title:candidate.title,scope:candidate.description,officialPlaces:[...new Set([...candidate.cityProc,...candidate.cityLots])],officialPlacesComplete:candidate.officialPlacesComplete,worksiteNuts:candidate.performanceNuts});
   const d=site.latitude!==undefined&&site.longitude!==undefined?distanceKm(center.center_lat,center.center_lon,site.latitude,site.longitude):null;
   const distanceClass=site.worksite_set?worksiteRanges(site.worksite_set,center).worksite_range:tenderScanDistance(d,center.radius_km,site.location_accuracy_km??null);
   const areaClass=site.worksite_set?distanceClass:site.location_review_status==="located"?distanceClass:"unknown";
   // Existing-case reconciliation is compulsory even for competition notices.
   // Change notices always need exact original/procedure evidence, not a title
   // match. None of these rows are automatically admitted or updated.
   const disposition=!matchedIndustries.length?"outside_industry":areaClass==="outside"||areaClass==="all_outside"?"outside_radius":candidate.form==="change"?"reconcile_change":areaClass==="inside"||areaClass==="all_inside"?"review_original":"verify_worksite";
   return {...candidate,noticeUrl:"https://ted.europa.eu/en/notice/-/detail/"+candidate.id,priorUrl:candidate.prior?"https://ted.europa.eu/en/notice/-/detail/"+candidate.prior:null,matchedIndustries,site,distanceKm:d,areaClass,disposition};
  }};
 }finally{hook.deregister();}
}
