import type {Phase,LocationFilter,LocationBucket} from "./tender-loop-view";
import {DEADLINE_LABELS} from "./tender-workspace-view";
export type AgendaKind="all"|"offer"|"questions"|"visit";
export type AgendaPeriod="upcoming"|"past";
export type AgendaFilters={phase:string;location:LocationFilter;q:string;radius:number|null;period:AgendaPeriod;days:number;kind:AgendaKind};
export type AgendaRow={tenderId:string;title:string;status:Phase;kind:Exclude<AgendaKind,"all">;at:string;location_bucket:LocationBucket};
export type AgendaCounts={total:number;caseTotal:number;kindCounts:Record<Exclude<AgendaKind,"all">,number>};
export type AgendaPage={asOf:string;from:string;to:string;period:AgendaPeriod;days:number;kind:AgendaKind;limit:number;hasMore:boolean;nextCursor:string|null;radius:number;phase:string;location:string;order:string};
export const AGENDA_LABELS:Record<AgendaKind,string>={all:"Wszystkie terminy",...DEADLINE_LABELS};
export function buildAgendaQuery(filters:AgendaFilters,limit=30,cursor?:string|null){
 const dayCount=Math.max(1,Math.min(90,Math.round(filters.days)));
 const params=new URLSearchParams({format:"agenda",phase:filters.phase,location:filters.location,period:filters.period,days:String(dayCount),kind:filters.kind,limit:String(limit)});
 const q=filters.q.trim().slice(0,100);if(q)params.set("q",q);
 if(filters.radius!=null)params.set("radius",String(Math.max(1,Math.min(150,Math.round(filters.radius)))));
 if(cursor)params.set("cursor",cursor);
 return params.toString();
}
export function assertAgenda(data:{deadlines?:AgendaRow[];counts?:AgendaCounts;agenda?:AgendaPage}|null|undefined){
 if(!data||!Array.isArray(data.deadlines)||!data.counts||!Number.isFinite(data.counts.total)||!Number.isFinite(data.counts.caseTotal)||!data.counts.kindCounts||!data.agenda||!Number.isFinite(Date.parse(data.agenda.asOf))||!Number.isFinite(Date.parse(data.agenda.from))||!Number.isFinite(Date.parse(data.agenda.to)))throw new Error("Serwer nie zwrócił odrębnego terminarza TenderLoop. Odśwież po aktualizacji aplikacji.");
}
const dayFormat=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"});
const headingFormat=new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",weekday:"long",year:"numeric",month:"long",day:"numeric"});
export const agendaRowKey=(row:AgendaRow)=>`${row.tenderId}:${row.kind}:${row.at}`;
/** Preserve server cursor ordering; rows at the same instant are distinct case/kind obligations. */
export function agendaGroups(rows:readonly AgendaRow[]){
 const groups:Array<{key:string;label:string;rows:AgendaRow[]}>=[];const seen=new Set<string>();
 for(const row of rows){const at=new Date(row.at),id=agendaRowKey(row);if(!Number.isFinite(at.getTime())||seen.has(id))continue;seen.add(id);
  const key=dayFormat.format(at),previous=groups.at(-1);
  if(previous?.key===key)previous.rows.push(row);else groups.push({key,label:headingFormat.format(at),rows:[row]});
 }
 return groups;
}
