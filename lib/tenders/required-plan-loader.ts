import 'server-only';
import type {createServiceSupabaseClient} from '../supabase/service';
import {prioritizedPlanTargets,requiredPlanHint,matchRequiredPlan,type PlanFactCase,type PlanFactOrigin,type PlanFactCandidate} from './required-plan-evidence';
import type {PlanForecast} from './plan-forecast';
import type {ScanSettings} from './run-scan';
type Db=ReturnType<typeof createServiceSupabaseClient>;
const fields='id,title,buyer,source,external_id,source_url,published_at,offer_deadline,value_pln,planned_value_pln,location_review_status,location_review_source,latitude,longitude,location_accuracy_km,worksite_set';
async function readOrigins(db:Db,workspaceId:string,ids:readonly string[]):Promise<PlanFactOrigin[]>{
 const result:PlanFactOrigin[]=[];
 for(let i=0;i<ids.length;i+=40){const group=ids.slice(i,i+40);const read=await db.from('tender_events').select('tender_id,kind,detail',{count:'exact'}).eq('workspace_id',workspaceId).in('kind',['source_added','required_fact_source_checked']).in('tender_id',group).limit(100);if(read.error||read.count!==read.data?.length)throw Error('Niekompletny odczyt powiązań planów.');result.push(...(read.data??[]) as unknown as PlanFactOrigin[]);}
 return result;
}
export async function readRequiredPlanPriorities(db:Db,profiles:readonly(ScanSettings&{workspace_id:string})[],now:Date){
 const input=[];
 for(const c of profiles.slice(0,8)){
  if(!c.sources.includes('bzp'))continue;
  const read=await db.from('tender_cases').select(fields).eq('workspace_id',c.workspace_id).eq('source','bzp').is('value_pln',null).is('planned_value_pln',null).eq('location_review_status','located').gt('offer_deadline',now.toISOString()).not('status','in','(rejected,archived,submitted)').order('offer_deadline',{ascending:true}).order('id',{ascending:true}).limit(100);
  if(read.error)continue;const cases=(read.data??[]) as unknown as PlanFactCase[];
  const origins=await readOrigins(db,c.workspace_id,cases.map(t=>t.id));
  input.push(...cases.map(t=>({case:t,origins,center:c})));
 }
 return prioritizedPlanTargets(input,now);
}
export async function readRequiredPlanEvidence(db:Db,workspaceId:string,cases:readonly PlanFactCase[]):Promise<Map<string,PlanFactCandidate>>{
 const missing=cases.filter(c=>c.source==='bzp'&&c.value_pln==null&&c.planned_value_pln==null&&c.worksite_set==null);
 if(!missing.length)return new Map();
 const runs=await db.from('tender_scan_runs').select('forecast:summary->planForecast').eq('workspace_id',workspaceId).like('run_key','daily:%').not('finished_at','is',null).not('summary->planForecast','is',null).order('finished_at',{ascending:false}).limit(10);
 if(runs.error)throw runs.error;
 const forecasts=((runs.data??[]) as unknown as {forecast:PlanForecast|null}[]).flatMap(r=>r.forecast?[r.forecast]:[]);
 if(!forecasts.length)return new Map();
 const origins=await readOrigins(db,workspaceId,missing.map(t=>t.id));
 const matches=new Map<string,PlanFactCandidate>();
 for(const t of missing){const hint=requiredPlanHint(t,origins);const candidate=hint&&matchRequiredPlan(hint,forecasts);if(candidate)matches.set(t.id,candidate);}
 return matches;
}
