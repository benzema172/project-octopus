import {classifyTenderIndustries,type TenderIndustry} from "./industries";
import {extractWorksite} from "./worksite";
import {latestPlanVersions,type PlanOpportunity} from "./plan-radar";
import type {PlanForecast} from "./plan-forecast";
import {recentNoticePlanHints} from "./notice-plan-references";
export type ForecastRow=PlanOpportunity&{publisher:string|null;industries:TenderIndustry[];location:{name:string;lat:number;lon:number;accuracy:number}|null;locationHint:string|null;origin:"automatic"|"verified"|"initial";older:boolean;publishedNotice:string|null;previous:{amountNet:number|null;period:string;title:string;ref:string}|null;observedAt:string|null};
// Only title-derived explicit worksites; ambiguous, multi-place and area
// records stay unlocated. Never use the BIP publisher's seat as a coordinate.
export function forecastRows(snapshots:readonly PlanForecast[],verified:readonly PlanOpportunity[],summaries:readonly unknown[]):ForecastRow[]{
 const entries=new Map<string,{row:PlanOpportunity;publisher:string|null;origin:ForecastRow["origin"];observedAt:string|null}>();
 const versioned=new Map<string,PlanOpportunity[]>(),all:PlanOpportunity[]=[];
 const add=(row:PlanOpportunity,publisher:string|null,origin:ForecastRow["origin"],observedAt:string|null)=>{
  all.push(row);const key=row.family+":"+row.position,versions=versioned.get(key)??[];
  if(!versions.some(v=>v.version===row.version))versions.push(row);versioned.set(key,versions);
  const old=entries.get(key);if(!old||row.version>old.row.version||row.version===old.row.version&&origin==="verified"&&old.origin!=="verified")entries.set(key,{row,publisher:publisher??old?.publisher??null,origin,observedAt});
 };
 // Input newest first; identical versions don't create duplicates or changes.
 for(const snapshot of snapshots.slice(0,11))for(const p of snapshot.plans??[])for(const row of p.records??[])add(row,p.publisher,snapshot.initial?"initial":"automatic",snapshot.checkedAt);
 for(const row of verified)add(row,null,"verified",null);
 const latest=latestPlanVersions(all),hints=recentNoticePlanHints(summaries).items;
 return [...entries.values()].map(({row,publisher,origin,observedAt})=>{
  const worksite=extractWorksite({title:row.title});
  const location=worksite.location_review_status==="located"&&worksite.work_location&&Number.isFinite(worksite.latitude)&&Number.isFinite(worksite.longitude)&&Number.isFinite(worksite.location_accuracy_km)?{name:worksite.work_location,lat:worksite.latitude!,lon:worksite.longitude!,accuracy:worksite.location_accuracy_km!}:null;
  const previous=versioned.get(row.family+":"+row.position)?.filter(v=>v.version<row.version).sort((a,b)=>b.version-a.version)[0];
  // Only an explicit exact version/position hint proves an observed notice.
  const notice=hints.find(h=>h.ref===row.ref&&h.positions.includes(row.position));
  return {...row,publisher,origin,observedAt,industries:forecastIndustries(row.title),location,locationHint:worksite.work_location??null,older:row.version<latest[row.family],publishedNotice:notice?.noticeUrl??null,previous:previous?{amountNet:previous.amountNet,period:previous.period,title:previous.title,ref:previous.ref}:null};
 }).sort((a,b)=>b.planYear-a.planYear||b.publicationDate.localeCompare(a.publicationDate)||a.title.localeCompare(b.title,"pl"));
}

// Plan titles are often shorter than BZP notices. Add clear construction
// wording only, not services and supply-only titles; categories stay suggestions.
export function forecastIndustries(title:string):TenderIndustry[]{const found=classifyTenderIndustries({title});const folded=title.toLowerCase().replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"");if(/\b(?:modernizacj|remont|adaptacj|przebudow|budow)[a-z]* (?:lokal|plac[a-z]* zabaw|punkt[a-z]* selektywnego zbierania odpadow)|\bzagospodarowanie przestrzeni publicznej\b|\butworzenie pola namiotowego\b/.test(folded)&&!found.includes("construction"))found.push("construction");return found;}
