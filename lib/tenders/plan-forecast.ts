import {importPlanRadar,type PlanOpportunity} from "./plan-radar";
import type {PlanDiscoveryCandidate} from "./plan-discovery";
import {previewOfficialPlan} from "./official-plan";

// Separate the machine-read snapshot from the human-approved portfolio. A
// snapshot is evidence of what was readable on a day, not an offer or budget.
export type ForecastPlan={ref:string;publisher:string;sourceId:string;publicationDate:string;planYear:number;sha256:string;warnings:string[];records:PlanOpportunity[]};
export type PlanForecast={initial?:boolean;checkedAt:string;plans:ForecastPlan[];unavailable:{ref:string;sourceId:string}[];deferred:number};
export const MAX_FORECAST_PLANS=8;
export async function readPlanForecast(candidates:readonly PlanDiscoveryCandidate[],now:Date,reader:typeof previewOfficialPlan=previewOfficialPlan):Promise<PlanForecast>{
 const year=Number(new Intl.DateTimeFormat("en",{timeZone:"Europe/Warsaw",year:"numeric"}).format(now));
 // Round robin across sources, newest reference first within a source. The
 // reference year can precede the plan year (e.g. 2025 reference for 2026).
 const groups=new Map<string,PlanDiscoveryCandidate[]>(),seen=new Set<string>();
 for(const c of [...candidates].sort((a,b)=>b.ref.localeCompare(a.ref))){
  if(!/^\d{4}\/BZP \d{8}\/(?:0[1-9]|[1-9]\d)\/P$/.test(c.ref)||Number(c.ref.slice(0,4))<year-1||seen.has(c.ref))continue;
  seen.add(c.ref);const group=groups.get(c.sourceId)??[];group.push(c);groups.set(c.sourceId,group);
 }
 const selected:PlanDiscoveryCandidate[]=[];
 for(let i=0;i<MAX_FORECAST_PLANS;i++){for(const group of groups.values()){if(group[i]&&selected.length<MAX_FORECAST_PLANS)selected.push(group[i]);}}
 const results=await Promise.all(selected.map(async c=>{
  try{
   const p=await reader([],c.ref,fetch,true);
   if(p.ref!==c.ref||!p.publisher||p.publisher.toLocaleLowerCase("pl-PL")!==c.publisher.toLocaleLowerCase("pl-PL")||p.planYear<year||p.planYear>year+1)throw Error("Niepotwierdzona tożsamość planu");
   const parsed=importPlanRadar({...p,verified:true});
   if(parsed.errors.length||!parsed.records.length)throw Error("Niepewny odczyt");
   return {plan:{ref:c.ref,publisher:p.publisher,sourceId:c.sourceId,publicationDate:p.publicationDate,planYear:p.planYear,sha256:p.sha256,warnings:p.warnings,records:parsed.records}};
  }catch{return {unavailable:{ref:c.ref,sourceId:c.sourceId}};}
 }));
 return {checkedAt:now.toISOString(),plans:results.flatMap(r=>r.plan?[r.plan]:[]),unavailable:results.flatMap(r=>r.unavailable?[r.unavailable]:[]),deferred:Math.max(0,seen.size-selected.length)};
}
