import type {ExclusionQuery} from "@/lib/tenders/exclusions";
import type {WadiumFilter} from "@/lib/tenders/saved-filters";
import type {LocationFilter,Phase} from "./tender-loop-view";
export type DeadlineFilter="all"|"open"|"expired"|"unknown";
export const DEADLINE_FILTERS:Record<DeadlineFilter,string>={open:"Otwarte",unknown:"Bez ustalonego terminu",expired:"Po terminie",all:"Wszystkie terminy"};
export type ReadFilters={phase:string;location:LocationFilter;deadline:DeadlineFilter;q:string;radius:number|null;cpv?:string;wadium?:WadiumFilter;exclusions?:ExclusionQuery|null};
export type IndexCounts={total:number;workspaceTotal:number;mapTotal:number;excludedTotal?:number;phaseCounts:Partial<Record<Phase,number>>;locationCounts:Partial<Record<"inside"|"borderline"|"mixed"|"unknown"|"outside"|"local",number>>;deadlineCounts:Partial<Record<DeadlineFilter,number>>;worksiteSubsetCounts?:{partial:number;multi:number}};
export type IndexPage={format:"index"|"map";limit:number;asOf:string;hasMore:boolean;truncated:boolean;nextCursor:string|null;order:string;radius:number;phase:string;deadline:DeadlineFilter;location:string};
export type PageCursor={key:string;cursors:string[];startedAt:number};
/** Explicit whole-register search does not hide expired, outside, archived or personally hidden cases. */
export function globalSearchFilters(phrase:string,radius:number|null):ReadFilters|null{
 const q=phrase.trim().slice(0,100);return q?{phase:"all",location:"all",deadline:"all",q,radius,cpv:"",wadium:"all",exclusions:null}:null;
}
export function buildReadQuery(format:"index"|"map",filters:ReadFilters,limit:number,cursor?:string|null){
 const params=new URLSearchParams({format,phase:filters.phase,deadline:filters.deadline,location:filters.location,limit:String(limit)});
 if(filters.exclusions)params.set("exclusions",JSON.stringify(filters.exclusions));
 if(filters.cpv)params.set("cpv",filters.cpv);
 if(filters.wadium&&filters.wadium!=="all")params.set("wadium",filters.wadium);
 const q=filters.q.trim().slice(0,100);if(q)params.set("q",q);
 if(filters.radius!=null)params.set("radius",String(Math.max(1,Math.min(150,Math.round(filters.radius)))));
 if(format==="index"&&cursor)params.set("cursor",cursor);
 return params.toString();
}
export function readCursor(page:PageCursor|null,key:string,now:number){
 const valid=page?.key===key&&now-page.startedAt<3600000;
 const cursors=valid?page.cursors:[];
 return {cursor:cursors.at(-1)??null,page:cursors.length+1,cursors};
}
export function exactLocationCount(counts:IndexCounts|undefined,location:LocationFilter):number|null{
 if(!counts)return null;
 if(location==="partial"||location==="multi")return counts.worksiteSubsetCounts?.[location]??null;
 if(location==="all")return ["inside","borderline","mixed","unknown","outside"].reduce((sum,key)=>sum+(counts.locationCounts[key as keyof IndexCounts["locationCounts"]]??0),0);
 if(location==="local")return (counts.locationCounts.inside??0)+(counts.locationCounts.borderline??0)+(counts.locationCounts.mixed??0);
 return counts.locationCounts[location]??0;
}
export function assertPaginated<T>(data:{tenders?:T[];counts?:IndexCounts;index?:IndexPage}|null|undefined,format:"index"|"map"){
 if(!data||!Array.isArray(data.tenders)||data.index?.format!==format||!data.counts||!Number.isFinite(data.counts.total)||!Number.isFinite(data.counts.workspaceTotal)||!Number.isFinite(data.counts.mapTotal)||!data.counts.phaseCounts||!data.counts.locationCounts||!data.counts.deadlineCounts)throw new Error("Serwer nie zwrócił paginowanego indeksu TenderLoop. Odśwież po aktualizacji aplikacji.");
}

/** A map response is displayable only for its confirmed, current query. */
export function currentQueryData<T>(result:{key:string;workspaceId:string;data:T}|null,workspaceId:string,key:string,pending:boolean):T|undefined{
 return !pending&&result?.key===key&&result.workspaceId===workspaceId?result.data:undefined;
}
