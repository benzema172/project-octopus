import {PHASES,type Phase,type LocationFilter} from "./tender-loop-view";
import {assertPaginated,buildReadQuery,type IndexCounts,type IndexPage,type DeadlineFilter} from "./tender-paged-index";
import {compareOfferDeadline} from "./tender-workspace-view";

export const KANBAN_PHASES=["new","observed","formal","detailed","priced","submitted","rejected","archived"] as const satisfies readonly Phase[];
export const KANBAN_LIMIT=100;
export type KanbanFilters={phase:"all"|Phase;location:LocationFilter;deadline:DeadlineFilter;q:string};
export const KANBAN_DEFAULTS:KanbanFilters={phase:"all",location:"all",deadline:"all",q:""};
export type KanbanRow={id:string;title:string;status:Phase;reference?:string|null;buyer?:string|null;work_location?:string|null;location_bucket?:string|null;offer_deadline?:string|null;source?:string|null;updated_at?:string|null};
export type KanbanPage={tenders:KanbanRow[];counts:IndexCounts;index:IndexPage};
export function kanbanQuery(filters:KanbanFilters,cursor?:string|null){
 // Portfolio is deliberately separate from personal hidden records and map radius filters.
 return buildReadQuery("index",{...filters,radius:null},KANBAN_LIMIT,cursor);
}
const count=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>=0;
export function validateKanbanPage(raw:unknown,filters:KanbanFilters,previousAnchor?:string|null):KanbanPage{
 const data=raw as KanbanPage;assertPaginated(data,"index");
 const c=data.counts,p=data.index;
 if(p.phase!==filters.phase||p.location!==filters.location||p.deadline!==filters.deadline||p.limit!==KANBAN_LIMIT||!Number.isFinite(Date.parse(p.asOf))||(previousAnchor&&previousAnchor!==p.asOf)||!count(c.total)||!count(c.workspaceTotal)||c.total>c.workspaceTotal||data.tenders.length>KANBAN_LIMIT||typeof p.hasMore!=="boolean"||p.truncated!==false||(p.hasMore?typeof p.nextCursor!=="string"||!p.nextCursor:p.nextCursor!==null))throw Error("Niespójna strona tablicy. Odśwież dane.");
 const phases=c.phaseCounts;
 if(Object.keys(phases).some(k=>!Object.hasOwn(PHASES,k))||Object.values(phases).some(n=>!count(n)))throw Error("Niepotwierdzone liczniki etapów.");
 const sum=KANBAN_PHASES.reduce((a,k)=>a+(phases[k]??0),0);
 if(sum>c.workspaceTotal||(filters.phase==="all"?sum!==c.total:(phases[filters.phase]??0)!==c.total))throw Error("Niespójne liczniki etapów. Odśwież dane.");
 const ids=new Set<string>(),shown:Partial<Record<Phase,number>>={};
 for(const t of data.tenders){
  if(!t||typeof t.id!=="string"||!t.id||ids.has(t.id)||typeof t.title!=="string"||!t.title||!Object.hasOwn(PHASES,t.status)||filters.phase!=="all"&&t.status!==filters.phase||t.offer_deadline!=null&&typeof t.offer_deadline!=="string")throw Error("Nieprawidłowa sprawa na tablicy.");
  ids.add(t.id);shown[t.status]=(shown[t.status]??0)+1;
 }
 if(data.tenders.length>c.total||KANBAN_PHASES.some(k=>(shown[k]??0)>(phases[k]??0))||p.hasMore&&data.tenders.length!==KANBAN_LIMIT)throw Error("Niekompletna lub niespójna strona tablicy.");
 return data;
}
export function kanbanColumns(page:KanbanPage,phase:KanbanFilters["phase"],now:number){
 return KANBAN_PHASES.filter(k=>phase==="all"||phase===k).map(k=>({phase:k,label:PHASES[k],total:page.counts.phaseCounts[k]??0,rows:page.tenders.filter(t=>t.status===k).sort((a,b)=>compareOfferDeadline(a,b,now)||a.id.localeCompare(b.id))}));
}
