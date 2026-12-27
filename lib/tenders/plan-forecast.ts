import {importPlanRadar,type PlanOpportunity} from "./plan-radar";
import type {PlanDiscoveryCandidate} from "./plan-discovery";
import {previewOfficialPlan} from "./official-plan";
import {REQUIRED_PLAN_PRIORITY_LIMIT} from "./required-plan-evidence";

// Separate the machine-read snapshot from the human-approved portfolio. A
// snapshot is evidence of what was readable on a day, not an offer or budget.
export type ForecastPlan={ref:string;publisher:string;sourceId:string;publicationDate:string;planYear:number;sha256:string;warnings:string[];records:PlanOpportunity[]};
export type PlanForecast={initial?:boolean;checkedAt:string;plans:ForecastPlan[];unavailable:{ref:string;sourceId:string}[];deferred:number};
export const MAX_FORECAST_PLANS=24;
export async function readPlanForecast(candidates:readonly PlanDiscoveryCandidate[],now:Date,reader:typeof previewOfficialPlan=previewOfficialPlan,priority:readonly PlanDiscoveryCandidate[]=[]):Promise<PlanForecast>{
 const year=Number(new Intl.DateTimeFormat("en",{timeZone:"Europe/Warsaw",year:"numeric"}).format(now));
 // Round robin across sources, newest reference first within a source. The
 // reference year can precede the plan year (e.g. 2025 reference for 2026).
 const groups=new Map<string,PlanDiscoveryCandidate[]>(),seen=new Set<string>();
 for(const c of [...candidates].sort((a,b)=>b.ref.localeCompare(a.ref))){
  if(!/^\d{4}\/BZP \d{8}\/(?:0[1-9]|[1-9]\d)\/P$/.test(c.ref)||Number(c.ref.slice(0,4))<year-1||seen.has(c.ref))continue;
  seen.add(c.ref);const group=groups.get(c.sourceId)??[];group.push(c);groups.set(c.sourceId,group);
 }
 const selected:PlanDiscoveryCandidate[]=[];
 const eligible=new Map<string,PlanDiscoveryCandidate>();
 for(const p of priority.slice(0,REQUIRED_PLAN_PRIORITY_LIMIT)){if(!/^\d{4}\/BZP \d{8}\/(?:0[1-9]|[1-9]\d)\/P$/.test(p.ref)||Number(p.ref.slice(0,4))<year-1||eligible.has(p.ref))continue;
  const known=candidates.find(c=>c.ref===p.ref);if(known&&![known.publisher,...(known.publisherAliases??[])].some(n=>n.toLocaleLowerCase("pl-PL")===p.publisher.toLocaleLowerCase("pl-PL")))continue;eligible.set(p.ref,known??p);}
 selected.push(...eligible.values());
 const selectedRefs=new Set(selected.map(c=>c.ref));
 for(const p of selected)seen.add(p.ref);
 const grouped=[...groups.values()];const rotation=grouped.length?Math.floor(now.valueOf()/604800000)%grouped.length:0;const ordered=[...grouped.slice(rotation),...grouped.slice(0,rotation)];
 for(let i=0;i<MAX_FORECAST_PLANS;i++){for(const group of ordered){if(group[i]&&selected.length<MAX_FORECAST_PLANS&&!selectedRefs.has(group[i].ref)){selected.push(group[i]);selectedRefs.add(group[i].ref);}}}
 const readOne=async(c:PlanDiscoveryCandidate)=>{
  try{
   const p=await reader([],c.ref,fetch,true);
   if(p.ref!==c.ref||!p.publisher||![c.publisher,...(c.publisherAliases??[])].some(label=>label.toLocaleLowerCase("pl-PL")===p.publisher!.toLocaleLowerCase("pl-PL"))||p.planYear<(eligible.has(c.ref)?year-1:year)||p.planYear>year+1)throw Error("Niepotwierdzona tożsamość planu");
   const parsed=importPlanRadar({...p,verified:true});
   if(parsed.errors.length||!parsed.records.length)throw Error("Niepewny odczyt");
   return {plan:{ref:c.ref,publisher:p.publisher,sourceId:c.sourceId,publicationDate:p.publicationDate,planYear:p.planYear,sha256:p.sha256,warnings:p.warnings,records:parsed.records}};
  }catch{return {unavailable:{ref:c.ref,sourceId:c.sourceId}};}
 };
 const results:Awaited<ReturnType<typeof readOne>>[]=[];for(let i=0;i<selected.length;i+=6)results.push(...await Promise.all(selected.slice(i,i+6).map(readOne)));
 return {checkedAt:now.toISOString(),plans:results.flatMap(r=>r.plan?[r.plan]:[]),unavailable:results.flatMap(r=>r.unavailable?[r.unavailable]:[]),deferred:Math.max(0,seen.size-selected.length)};
}
