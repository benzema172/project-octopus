import {externalLink} from "./policy";
const day=86400000;
export const PREPARATION_KEY="preparation_tasks";
const definitions=[
 ["formal","Zweryfikuj wymagania formalne i kwalifikacje","offer_deadline",7,"suggested"],
 ["documents","Sprawdź komplet dokumentów i zmiany SWZ","offer_deadline",5,"suggested"],
 ["questions","Skontroluj pytania przed terminem zamawiającego","questions_deadline",0,"official"],
 ["visit","Zweryfikuj potrzebę wizji lokalnej i udział","site_visit_at",0,"official"],
 ["price","Sprawdź komplet trzech wariantów kosztorysu","offer_deadline",3,"suggested"],
 ["review","Kontrola oferty, podpisów i wadium","offer_deadline",1,"suggested"],
 ["submission","Termin składania ofert — potwierdź tryb złożenia","offer_deadline",0,"official"],
] as const;
export type PrepId=typeof definitions[number][0];
export type PrepStatus="open"|"review"|"done";
type Case={offer_deadline?:unknown;questions_deadline?:unknown;site_visit_at?:unknown;source_url?:string|null;procedure_url?:string|null;formal_checklist?:unknown;status?:string};
type Saved={status:PrepStatus;anchor:string|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validAssignee=(x:unknown):x is string=>typeof x==="string"&&uuid.test(x);
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const statuses=["open","review","done"];
export function knownDate(raw:unknown):string|null{
 if(typeof raw!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/i.test(raw))return null;
 const [y,m,d]=raw.slice(0,10).split("-").map(Number), date=new Date(Date.UTC(y,m-1,d));
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)return null;
 const t=Date.parse(raw);return Number.isFinite(t)?new Date(t).toISOString():null;
}
export function preparationTasks(tender:Case){
 const source=[tender.procedure_url,tender.source_url].find(s=>s&&externalLink(s))??null;
 const saved=obj(obj(tender.formal_checklist)[PREPARATION_KEY]);
 return definitions.map(([id,label,field,offset,kind])=>{
  const anchor=knownDate(tender[field]),due=anchor?new Date(Date.parse(anchor)-offset*day).toISOString():null,row=obj(saved[id]);
  const stored=statuses.includes(String(row.status))?row as Saved:null;
  const stale=!!stored&&stored.anchor!==anchor;const status:PrepStatus=stale&&stored.status!=="open"?"review":stored?.status??"open";
  return {id,label,field,offset,kind,due,anchor,source,status,stale,assignee:validAssignee(row.assignee)?row.assignee:null};
 });
}
export function updatePreparation(tender:Case,id:unknown,status:unknown):Record<string,unknown>|null {
 const task=preparationTasks(tender).find(t=>t.id===id);
 if(!task||!statuses.includes(String(status)))return null;
 const checklist=obj(tender.formal_checklist),saved=obj(checklist[PREPARATION_KEY]);
 return {...checklist,[PREPARATION_KEY]:{...saved,[task.id]:{...obj(saved[task.id]),status:status as PrepStatus,anchor:task.anchor}}};
}

// Assignment is independent of task state/anchor and never resolves a stale deadline.
export function assignPreparation(tender:Case,id:unknown,assignee:unknown,actor:string,at:string):Record<string,unknown>|null {
 const task=preparationTasks(tender).find(t=>t.id===id);
 if(!task||(assignee!==null&&!validAssignee(assignee)))return null;
 const checklist=obj(tender.formal_checklist),saved=obj(checklist[PREPARATION_KEY]),row=obj(saved[task.id]);
 return {...checklist,[PREPARATION_KEY]:{...saved,[task.id]:{...row,assignee,assigned_by:actor,assigned_at:at}}};
}
