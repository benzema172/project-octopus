import type {EstimateInput,EstimateRow} from "./estimates";
import {validPurchaseDate} from "./material-purchase-basis";

export const WORK_SCHEDULE_KEY="work_schedule_book";
export const WORK_PLAN_LIMIT=5,WORK_TASK_LIMIT=60,WORK_ROW_LIMIT=25,MAX_WORKDAYS=1500;
type Mode="labor"|"production"|"manual";
export type WorkTaskInput={id:string;name:string;rowIds:string[];after:string[];mode:Mode;crew:number;hours:number;rate:number|null;days:number|null;basis:string};
type WorkSource={id:string;label:string;reference:string;documentRevision:string;unit:string;quantity:number;laborHours:number|null};
export type WorkTask=WorkTaskInput&{sources:WorkSource[]};
export type WorkPlanInput={name:string;start:string;target:string|null;weekdays:number[];excluded:string[];capacity:number|null;tasks:WorkTaskInput[]};
export type WorkPlan=Omit<WorkPlanInput,"tasks">&{schema:1;id:string;revision:number;documentKey:string;recordedAt:string;recordedBy:string;fullRowCount:number;tasks:WorkTask[]};
export type WorkBook={schema:1;plans:WorkPlan[]};
type Calendar=Pick<WorkPlanInput,"start"|"target"|"weekdays"|"excluded"|"capacity">;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const txt=(v:unknown,max:number,min=1):v is string=>typeof v==="string"&&v.trim().length>=min&&v.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const number=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const date=(v:unknown):v is string=>typeof v==="string"&&validPurchaseDate(v)&&v>="2000-01-01"&&v<="2199-12-31";
const stamp=(v:unknown):v is string=>txt(v,40)&&Number.isFinite(Date.parse(v));
const unique=(v:unknown[])=>new Set(v).size===v.length;
const mode=(v:unknown):v is Mode=>v==="labor"||v==="production"||v==="manual";
const taskKeys=["id","name","rowIds","after","mode","crew","hours","rate","days","basis"];
const calendarKeys=["name","start","target","weekdays","excluded","capacity","tasks"];
const dayMs=86400000;
function validCalendar(c:Record<string,unknown>):c is Record<string,unknown>&Calendar{
 return date(c.start)&&(c.target===null||date(c.target)&&c.target>=c.start)&&Array.isArray(c.weekdays)&&c.weekdays.length>=1&&c.weekdays.length<=7&&c.weekdays.every(x=>int(x,0,6))&&unique(c.weekdays)&&Array.isArray(c.excluded)&&c.excluded.length<=100&&c.excluded.every(x=>date(x)&&x>=String(c.start))&&unique(c.excluded)&&(c.capacity===null||int(c.capacity,1,1000));
}
function validTask(raw:unknown):raw is WorkTaskInput{
 if(!obj(raw)||!exact(raw,taskKeys)||!uuid(raw.id)||!txt(raw.name,150)||!Array.isArray(raw.rowIds)||raw.rowIds.length>WORK_ROW_LIMIT||!raw.rowIds.every(x=>txt(x,100))||!unique(raw.rowIds)||!Array.isArray(raw.after)||raw.after.length>20||!raw.after.every(uuid)||!unique(raw.after)||raw.after.includes(raw.id)||!mode(raw.mode)||!int(raw.crew,0,1000)||!number(raw.hours,0,24)||!txt(raw.basis,300))return false;
 if((raw.crew===0)!==(raw.hours===0)||raw.crew>0&&raw.hours<0.25)return false;
 return raw.mode==="manual"?raw.rate===null&&int(raw.days,1,MAX_WORKDAYS):
  raw.crew>0&&raw.days===null&&(raw.mode==="labor"?raw.rate===null&&raw.rowIds.length>0:number(raw.rate,0.000001,1e9)&&raw.rowIds.length===1);
}
function source(r:EstimateRow):WorkSource|null{
 if(!r||!txt(r.id,100)||!txt(r.label,250)||!txt(r.reference??"",500,0)||!txt(r.document_revision??"",250,0)||!txt(r.unit,30)||!number(r.quantity,0.000001,1e9)||!Array.isArray(r.applies_to)||!r.applies_to.includes("full"))return null;
 return {id:r.id,label:r.label,reference:r.reference??"",documentRevision:r.document_revision??"",unit:r.unit,quantity:r.quantity,laborHours:r.pricing_state==="confirmed"&&number(r.labor_hours,0.000001,1e9)?r.labor_hours:null};
}
function validSource(r:unknown):r is WorkSource{
 return obj(r)&&exact(r,["id","label","reference","documentRevision","unit","quantity","laborHours"])&&txt(r.id,100)&&txt(r.label,250)&&txt(r.reference,500,0)&&txt(r.documentRevision,250,0)&&txt(r.unit,30)&&number(r.quantity,0.000001,1e9)&&(r.laborHours===null||number(r.laborHours,0.000001,1e9));
}
function ceilDays(x:number){const n=Math.round(x);return n>=1&&Math.abs(n-x)<=Math.min(1e-8,Number.EPSILON*Math.max(1,x)*4)?n:Math.ceil(x);}
export function workTaskDuration(task:WorkTask){
 const capacity=task.crew*task.hours;
 let calculatedHours:number|null=null,days:number;
 if(task.mode==="labor"){
  if(!capacity||!task.sources.length||task.sources.some(s=>s.laborHours===null))return null;
  calculatedHours=task.sources.reduce((a,s)=>a+s.quantity*s.laborHours!,0);
  if(!number(calculatedHours,0.000001,1e12))return null;
  days=ceilDays(calculatedHours/capacity);
 }else if(task.mode==="production"){
  if(task.sources.length!==1||!task.rate||!capacity)return null;days=ceilDays(task.sources[0].quantity/task.rate);
 }else{if(task.days===null)return null;days=task.days;}
 if(!int(days,1,MAX_WORKDAYS))return null;
 return {days,calculatedHours,reservedHoursPerDay:capacity};
}
export function attachWorkTask(raw:unknown,input:EstimateInput):WorkTask|null{
 if(!validTask(raw)||!Array.isArray(input.rows)||input.rows.length>750)return null;
 const sources:WorkSource[]=[];
 for(const id of raw.rowIds){const rows=input.rows.filter(r=>r?.id===id);if(rows.length!==1)return null;const item=source(rows[0]);if(!item)return null;sources.push(item);}
 const task={...raw,sources};
 return workTaskDuration(task)?task:null;
}
export function workPlanCurrent(p:WorkPlan,revision:number,key:string|null,pending:number){return revision===p.revision&&key===p.documentKey&&!pending;}
type ScheduledTask={task:WorkTask;days:number;calculatedHours:number|null;reservedHoursPerDay:number;earlyStart:number;earlyFinish:number;lateStart:number;lateFinish:number;float:number;critical:boolean;startsOn:string;finishesOn:string};
type WorkResult={ok:true;totalDays:number;startsOn:string;finishesOn:string;targetMet:boolean|null;tasks:ScheduledTask[];load:{date:string;workers:number;reservedHours:number;overCapacity:boolean}[];peakWorkers:number;overCapacityDays:number;assignedRows:number;unassignedRows:number};
type Failure={ok:false;error:string};
const fail=(error:string):Failure=>({ok:false,error});
function workingDates(c:Calendar,count:number):string[]|null{
 const excluded=new Set(c.excluded),weekdays=new Set(c.weekdays),first=Date.parse(c.start+"T00:00:00Z");
 if(!Number.isFinite(first)||!weekdays.has(new Date(first).getUTCDay())||excluded.has(c.start))return null;
 const days:string[]=[];
 for(let i=0;i<5000&&days.length<count;i++){const d=new Date(first+i*dayMs),name=d.toISOString().slice(0,10);if(!date(name))return null;if(weekdays.has(d.getUTCDay())&&!excluded.has(name))days.push(name);}
 return days.length===count?days:null;
}
export function solveWorkPlan(p:Pick<WorkPlan,"start"|"target"|"weekdays"|"excluded"|"capacity"|"tasks"|"fullRowCount">):WorkResult|Failure{
 if(!validCalendar(p)||!int(p.fullRowCount,1,750)||!Array.isArray(p.tasks)||!p.tasks.length||p.tasks.length>WORK_TASK_LIMIT)return fail("Uzupełnij poprawny kalendarz i co najmniej jedną aktywność.");
 const ids=new Map<string,WorkTask>(),usedRows=new Set<string>(),durations=new Map<string,NonNullable<ReturnType<typeof workTaskDuration>>>();
 for(const t of p.tasks){
  if(!obj(t)||!exact(t,[...taskKeys,"sources"]))return fail("Nieprawidłowa aktywność.");
  const {sources,...task}=t;
  if(!validTask(task)||!Array.isArray(sources)||sources.length!==task.rowIds.length||!sources.every((s,i)=>validSource(s)&&s.id===task.rowIds[i])||ids.has(task.id))return fail("Nieprawidłowe lub powtórzone aktywności i źródła.");
  for(const s of sources){if(usedRows.has(s.id))return fail("Ta sama pozycja FULL występuje w więcej niż jednej aktywności.");usedRows.add(s.id);}
  const duration=workTaskDuration(t);if(!duration)return fail("Brak potwierdzonego czasu lub wydajności dla: "+task.name);
  ids.set(task.id,t);durations.set(task.id,duration);
 }
 if(usedRows.size===0)return fail("Powiąż przynajmniej jedną pozycję zapisanego FULL. Czynności pomocnicze mogą mieć pusty zakres.");
 if(usedRows.size>p.fullRowCount)return fail("Zakres wykracza poza zapisane pozycje FULL.");
 const followers=new Map<string,string[]>(),indegree=new Map<string,number>();
 for(const t of p.tasks){followers.set(t.id,[]);indegree.set(t.id,t.after.length);}
 for(const t of p.tasks)for(const predecessor of t.after){const f=followers.get(predecessor);if(!f)return fail("Brak aktywności poprzedzającej: "+t.name);f.push(t.id);}
 const queue=p.tasks.filter(t=>!t.after.length).map(t=>t.id),ordered:string[]=[];
 const early=new Map<string,{start:number;finish:number}>();
 while(queue.length){const id=queue.shift()!,t=ids.get(id)!;ordered.push(id);
  const start=Math.max(0,...t.after.map(a=>early.get(a)!.finish)),finish=start+durations.get(id)!.days;
  if(finish>MAX_WORKDAYS)return fail("Przekroczono limit 1500 dni roboczych.");
  early.set(id,{start,finish});
  for(const f of followers.get(id)!){const n=indegree.get(f)!-1;indegree.set(f,n);if(n===0)queue.push(f);}
 }
 if(ordered.length!==p.tasks.length)return fail("Zależności tworzą cykl.");
 const totalDays=Math.max(...[...early.values()].map(x=>x.finish)),dates=workingDates(p,totalDays);
 if(!dates)return fail("Początek musi być dniem roboczym i mieścić się w granicach kalendarza.");
 const late=new Map<string,{start:number;finish:number}>();
 for(const id of [...ordered].reverse()){const successors=followers.get(id)!;
  const finish=successors.length?Math.min(...successors.map(s=>late.get(s)!.start)):totalDays;late.set(id,{start:finish-durations.get(id)!.days,finish});
 }
 const load=dates.map(date=>({date,workers:0,reservedHours:0,overCapacity:false}));
 const scheduled=ordered.map(id=>{
  const task=ids.get(id)!,a=early.get(id)!,b=late.get(id)!,duration=durations.get(id)!;
  for(let d=a.start;d<a.finish;d++){load[d].workers+=task.crew;load[d].reservedHours+=duration.reservedHoursPerDay;}
  const slack=b.start-a.start;
  return {task,...duration,earlyStart:a.start,earlyFinish:a.finish,lateStart:b.start,lateFinish:b.finish,float:slack,critical:slack===0,startsOn:dates[a.start],finishesOn:dates[a.finish-1]};
 });
 for(const day of load)day.overCapacity=p.capacity!==null&&day.workers>p.capacity;
 return {ok:true,totalDays,startsOn:dates[0],finishesOn:dates[totalDays-1],targetMet:p.target===null?null:dates[totalDays-1]<=p.target,tasks:scheduled,load,peakWorkers:Math.max(...load.map(d=>d.workers)),overCapacityDays:load.filter(d=>d.overCapacity).length,assignedRows:usedRows.size,unassignedRows:p.fullRowCount-usedRows.size};
}
export function buildWorkPlan(raw:unknown,input:EstimateInput,key:string,actor:string,at:string,id:string):{ok:true;plan:WorkPlan;result:WorkResult}|Failure{
 if(!obj(raw)||!exact(raw,[...calendarKeys,"revision","documentKey","confirmed"])||!txt(raw.name,150)||!validCalendar(raw)||!int(raw.revision,1,1e6)||raw.revision!==input.revision||raw.documentKey!==key||!txt(key,24000)||raw.confirmed!==true||!Array.isArray(raw.tasks)||!raw.tasks.length||raw.tasks.length>WORK_TASK_LIMIT||!Array.isArray(input.rows)||input.rows.length>750||!uuid(id)||!uuid(actor)||!stamp(at))return fail("Uzupełnij aktualny zapisany zakres, nazwę, daty i kalendarz.");
 const tasks:WorkTask[]=[];
 for(const t of raw.tasks){const attached=attachWorkTask(t,input);if(!attached)return fail("Nie można powiązać aktywności z zapisaną pozycją FULL lub ustalić czasu. Sprawdź ilość, r-g, wydajność i podstawę.");tasks.push(attached);}
 const plan:WorkPlan={schema:1,id,name:raw.name.trim(),revision:raw.revision,documentKey:key,recordedAt:at,recordedBy:actor,fullRowCount:input.rows.filter(r=>r&&Array.isArray(r.applies_to)&&r.applies_to.includes("full")).length,start:raw.start,target:raw.target,weekdays:[...raw.weekdays].sort(),excluded:[...raw.excluded].sort(),capacity:raw.capacity,tasks};
 const result=solveWorkPlan(plan);return result.ok?{ok:true,plan,result}:result;
}
export function readWorkBook(checklist:unknown):WorkBook|null{
 if(!obj(checklist)||!Object.hasOwn(checklist,WORK_SCHEDULE_KEY))return {schema:1,plans:[]};
 const b=checklist[WORK_SCHEDULE_KEY];if(!obj(b)||!exact(b,["schema","plans"])||b.schema!==1||!Array.isArray(b.plans)||b.plans.length>WORK_PLAN_LIMIT)return null;
 const ids=new Set<string>();
 for(const p of b.plans){
  if(!obj(p)||!exact(p,[...calendarKeys,"schema","id","revision","documentKey","recordedAt","recordedBy","fullRowCount"])||p.schema!==1||!uuid(p.id)||ids.has(p.id)||!txt(p.name,150)||!int(p.revision,1,1e6)||!txt(p.documentKey,24000)||!stamp(p.recordedAt)||!uuid(p.recordedBy)||!validCalendar(p)||!int(p.fullRowCount,1,750)||!Array.isArray(p.tasks)||!solveWorkPlan(p as WorkPlan).ok)return null;
  ids.add(p.id);
 }
 return b as WorkBook;
}
export function duplicateWorkPlan(book:WorkBook,p:WorkPlan){
 const signature=(x:WorkPlan)=>JSON.stringify([x.name,x.revision,x.documentKey,x.start,x.target,x.weekdays,x.excluded,x.capacity,x.tasks.map(t=>({...t,id:null,after:t.after.map(id=>x.tasks.findIndex(a=>a.id===id)).sort((a,b)=>a-b)}))]);
 return book.plans.some(x=>signature(x)===signature(p));
}
