import {parseFavoriteCriteria,type FavoriteCriteria,SAVED_FILTER_LOCATIONS,SAVED_FILTER_DEADLINES} from "../../lib/tenders/saved-filters";
import {INDUSTRY_CATALOG} from "../../lib/tenders/industries";
import {WORKSPACE_VIEWS,type WorkspaceView} from "./tender-workspace-view";
import {KANBAN_PHASES,KANBAN_DEFAULTS,type KanbanFilters} from "./tender-kanban";
import type {AgendaKind,AgendaPeriod} from "./tender-agenda-view";
export const VIEW_MEMORY_TTL_MS=30*24*60*60*1000;
type TopView=Exclude<WorkspaceView,"detail">;
export type MainViewMemory={view:TopView;criteria:FavoriteCriteria;exclusions:"visible"|"hidden"|"all";agenda:{period:AgendaPeriod;days:number;kind:AgendaKind};planLayer:boolean;elapsedPlans:boolean;mapFiltersOpen:boolean};
export const MAIN_VIEW_DEFAULTS:MainViewMemory={view:"overview",criteria:{phase:"active",deadline:"open",location:"local",q:"",radius:null,cpv:"",wadium:"all"},exclusions:"visible",agenda:{period:"upcoming",days:30,kind:"all"},planLayer:false,elapsedPlans:false,mapFiltersOpen:false};
export type PlanViewMemory={branch:string;location:string;query:string;year:string;status:string;sort:string};
export const PLAN_VIEW_DEFAULTS:PlanViewMemory={branch:"profile",location:"local",query:"",year:"all",status:"active",sort:"period"};
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const only=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).every(k=>keys.includes(k));
const known=(xs:readonly string[],x:unknown):x is string=>typeof x==="string"&&xs.includes(x);
const query=(x:unknown):x is string=>typeof x==="string"&&x.length<=100&&!/[\u0000-\u001f\u007f]/u.test(x);
export function parseMainViewMemory(raw:unknown):MainViewMemory|null{
 if(!object(raw)||!only(raw,["view","criteria","exclusions","agenda","planLayer","elapsedPlans","mapFiltersOpen"])||typeof raw.view!=="string"||raw.view==="detail"||!Object.hasOwn(WORKSPACE_VIEWS,raw.view))return null;
 const criteria=parseFavoriteCriteria(raw.criteria),a=raw.agenda;
 if(!criteria||!known(["visible","hidden","all"],raw.exclusions)||!object(a)||!only(a,["period","days","kind"])||!known(["upcoming","past"],a.period)||typeof a.days!=="number"||![1,3,7,14,30,60,90].includes(a.days)||!known(["all","offer","questions","visit"],a.kind)||typeof raw.planLayer!=="boolean"||typeof raw.elapsedPlans!=="boolean"||typeof raw.mapFiltersOpen!=="boolean")return null;
 return {view:raw.view as TopView,criteria,exclusions:raw.exclusions as MainViewMemory["exclusions"],agenda:{period:a.period as AgendaPeriod,days:a.days,kind:a.kind as AgendaKind},planLayer:raw.planLayer,elapsedPlans:raw.elapsedPlans,mapFiltersOpen:raw.mapFiltersOpen};
}
export function parseKanbanViewMemory(raw:unknown):KanbanFilters|null{
 if(!object(raw)||!only(raw,["phase","location","deadline","q"])||!known(["all",...KANBAN_PHASES],raw.phase)||!known(SAVED_FILTER_LOCATIONS,raw.location)||!known(SAVED_FILTER_DEADLINES,raw.deadline)||!query(raw.q))return null;
 return {phase:raw.phase as KanbanFilters["phase"],location:raw.location as KanbanFilters["location"],deadline:raw.deadline as KanbanFilters["deadline"],q:raw.q.trim()};
}
export function parsePlanViewMemory(raw:unknown):PlanViewMemory|null{
 if(!object(raw)||!only(raw,["branch","location","query","year","status","sort"])||!known(["profile","all","unknown",...Object.keys(INDUSTRY_CATALOG)],raw.branch)||!known(["local","all","inside","borderline","outside","unknown"],raw.location)||!query(raw.query)||typeof raw.year!=="string"||!(raw.year==="all"||/^20\d{2}$/.test(raw.year))||!known(["active","elapsed","all","changed","withdrawn","published"],raw.status)||!known(["period","value","distance"],raw.sort))return null;
 return {branch:raw.branch,location:raw.location,query:raw.query,year:raw.year,status:raw.status,sort:raw.sort};
}
export const KANBAN_VIEW_DEFAULTS=KANBAN_DEFAULTS;
export const viewMemoryKey=(kind:"main"|"kanban"|"plans",workspaceId:string,userId:string)=>`tender-view:v1:${kind}:${workspaceId}:${userId}`;
export function decodeViewMemory<T>(raw:string|null,parse:(v:unknown)=>T|null,now:number):T|null{
 if(!raw||raw.length>4096)return null;
 try{const x=JSON.parse(raw);if(!object(x)||!only(x,["version","savedAt","value"])||x.version!==1||typeof x.savedAt!=="number"||!Number.isSafeInteger(x.savedAt)||x.savedAt<=0||x.savedAt>now+60_000||now-x.savedAt>VIEW_MEMORY_TTL_MS)return null;return parse(x.value);}catch{return null;}
}
export function readViewMemory<T>(key:string,parse:(v:unknown)=>T|null):T|null{try{return decodeViewMemory(localStorage.getItem(key),parse,Date.now());}catch{return null;}}
/** Local browser preferences only, never a case, estimate, cursor, or scan setting. */
export function saveViewMemory<T>(key:string,value:T,parse:(v:unknown)=>T|null){try{const valid=parse(value);if(!valid)return false;localStorage.setItem(key,JSON.stringify({version:1,savedAt:Date.now(),value:valid}));return true;}catch{return false;}}
