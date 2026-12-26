import {knownDate,preparationTasks,validAssignee,type PrepStatus} from "./preparation-tasks";
export const CUSTOM_PREP_KEY="custom_preparation_tasks";
export const CUSTOM_PREP_LIMIT=30;
type Case=Parameters<typeof preparationTasks>[0]&{revision_key?:unknown;source_revision_published_at?:unknown};
type Draft={label:string;due:string|null;minutes:number;assignee:string|null;after:string[]};
export type CustomTask=Draft&{id:string;status:PrepStatus;by:string;at:string};
type Book={schema:1;anchor:string;tasks:CustomTask[]};
const bag=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const statuses=["open","review","done"];
export function customAnchor(t:Case){return JSON.stringify([knownDate(t.offer_deadline),knownDate(t.questions_deadline),knownDate(t.site_visit_at),typeof t.revision_key==="string"?t.revision_key:null,knownDate(t.source_revision_published_at)]);}
export function civilDay(x:unknown):x is string {return typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&knownDate(x+"T00:00:00Z")!==null;}
export function warsawDay(x:unknown){const d=knownDate(x);return d?new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(d)):null;}
function draft(x:unknown):Draft|null{
 const r=bag(x);if(typeof r.label!=="string"||!r.label.trim()||r.label.trim().length>180||!(r.due===null||civilDay(r.due))||typeof r.minutes!=="number"||!Number.isInteger(r.minutes)||r.minutes<0||r.minutes>60000||!(r.assignee===null||validAssignee(r.assignee))||!Array.isArray(r.after)||r.after.length>10||r.after.some(v=>typeof v!=="string"||v.length>43)||new Set(r.after).size!==r.after.length)return null;
 return {label:r.label.trim(),due:r.due,minutes:r.minutes,assignee:r.assignee,after:[...r.after]};
}
const customId=(x:unknown):x is string=>typeof x==="string"&&x.startsWith("custom:")&&validAssignee(x.slice(7));
function validGraph(tasks:CustomTask[],t:Case){
 const fixed=new Set<string>(preparationTasks(t).map(x=>x.id)),by=new Map(tasks.map(x=>[x.id,x]));
 if(by.size!==tasks.length)return false;
 const seen=new Set<string>(),path=new Set<string>();
 function visit(id:string):boolean{
  if(fixed.has(id)||seen.has(id))return true;
  if(path.has(id)||!by.has(id))return false;
  path.add(id);if(!by.get(id)!.after.every(visit))return false;
  path.delete(id);seen.add(id);return true;
 }
 return tasks.every(x=>visit(x.id));
}
export function readCustomBook(t:Case):Book|null{
 const raw=bag(t.formal_checklist)[CUSTOM_PREP_KEY];
 if(raw===undefined)return {schema:1,anchor:customAnchor(t),tasks:[]};
 const r=bag(raw);if(r.schema!==1||typeof r.anchor!=="string"||r.anchor.length>2000||!Array.isArray(r.tasks)||r.tasks.length>CUSTOM_PREP_LIMIT)return null;
 const tasks:CustomTask[]=[];
 for(const rawTask of r.tasks){const q=bag(rawTask),d=draft(q);if(!d||!customId(q.id)||(typeof q.status!=="string"||!statuses.includes(q.status))||!validAssignee(q.by)||!knownDate(q.at))return null;tasks.push({...d,id:q.id,status:q.status as PrepStatus,by:q.by,at:q.at as string});}
 return validGraph(tasks,t)?{schema:1,anchor:r.anchor,tasks}:null;
}
export function customTaskView(t:Case){
 const book=readCustomBook(t);if(!book)return null;
 const stale=book.anchor!==customAnchor(t),fixed=new Map<string,PrepStatus>(preparationTasks(t).map(x=>[x.id,x.status])),by=new Map(book.tasks.map(x=>[x.id,x])),memo=new Map<string,PrepStatus>();
 function status(id:string):PrepStatus{if(fixed.has(id))return fixed.get(id)!;if(memo.has(id))return memo.get(id)!;const row=by.get(id);if(!row)return "review";const next=row.status==="done"&&(stale||row.after.some(d=>status(d)!=="done"))?"review":row.status;memo.set(id,next);return next;}
 return {stale,tasks:book.tasks.map(x=>({...x,effective:status(x.id),blocked:x.after.filter(d=>status(d)!=="done")}))};
}
function invalidate(tasks:CustomTask[],ids:Set<string>,actor:string,at:string):CustomTask[]{
 const affected=new Set(ids);let changed=true;
 while(changed){changed=false;for(const row of tasks)if(!affected.has(row.id)&&row.after.some(d=>affected.has(d))){affected.add(row.id);changed=true;}}
 return tasks.map(x=>affected.has(x.id)&&x.status==="done"?{...x,status:"review",by:actor,at}:x);
}
export function invalidateCustomDependencies(t:Case,checklist:Record<string,unknown>,fixedId:string,actor:string,at:string){
 if(!Object.hasOwn(bag(t.formal_checklist),CUSTOM_PREP_KEY))return checklist;
 const book=readCustomBook(t);if(!book)return checklist; // Preserve corrupt stored evidence without rewriting.
 const view=customTaskView(t)!;
 const tasks=invalidate(book.tasks,new Set([fixedId,...view.tasks.filter(x=>x.status==="done"&&x.effective!=="done").map(x=>x.id)]),actor,at);
 return {...checklist,[CUSTOM_PREP_KEY]:{...book,tasks}};
}
export function changeCustomTask(t:Case,raw:unknown,actor:string,at:string,newId:string):{book:Book;changedId:string}|null{
 const book=readCustomBook(t),view=customTaskView(t),op=bag(raw);
 if(!book||!view||!validAssignee(actor)||!knownDate(at))return null;
 let tasks=invalidate(book.tasks,new Set(view.tasks.filter(x=>x.status==="done"&&x.effective!=="done").map(x=>x.id)),actor,at);
 const existing=tasks.find(x=>x.id===op.id);let id:string;
 if(op.kind==="create"||op.kind==="edit"){
  const d=draft(op.task);if(!d||op.kind==="edit"&&!existing||op.kind==="create"&&(tasks.length>=CUSTOM_PREP_LIMIT||!customId(newId)||tasks.some(t=>t.id===newId)))return null;
  const last=warsawDay(t.offer_deadline);if(d.due&&last&&d.due>last)return null;
  id=existing&&op.kind==="edit"?existing.id:newId;
  const next:CustomTask={...d,id,status:existing&&op.kind==="edit"?"review":"open",by:actor,at};
  tasks=op.kind==="edit"?tasks.map(x=>x.id===id?next:x):[...tasks,next];
  tasks=invalidate(tasks,new Set([id]),actor,at);
 }else if(op.kind==="status"&&existing&&typeof op.status==="string"&&statuses.includes(op.status)){
  id=existing.id;
  const current={...t,formal_checklist:{...bag(t.formal_checklist),[CUSTOM_PREP_KEY]:{schema:1,anchor:customAnchor(t),tasks}}};
  const v=customTaskView(current)?.tasks.find(x=>x.id===id);
  if(op.status==="done"&&(!v||v.blocked.length>0||(v.due&&warsawDay(t.offer_deadline)&&v.due>warsawDay(t.offer_deadline)!)))return null;
  if(existing.status!==op.status||view.stale)tasks=invalidate(tasks,new Set([id]),actor,at);
  tasks=tasks.map(x=>x.id===id?{...x,status:op.status as PrepStatus,by:actor,at}:x);
 }else if(op.kind==="delete"&&existing&&!tasks.some(x=>x.after.includes(existing.id))){
  id=existing.id;tasks=tasks.filter(x=>x.id!==id);
 }else return null;
 if(!validGraph(tasks,t))return null;
 return {book:{schema:1,anchor:customAnchor(t),tasks},changedId:id};
}
