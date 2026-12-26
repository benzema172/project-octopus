import {calculateEstimates,type EstimateInput} from "./estimates";
import {solveWorkPlan,workPlanCurrent,attachWorkTask,type WorkPlan} from "./work-schedule";
import {validPurchaseDate} from "./material-purchase-basis";

export const CASH_LIMIT=120;
const maxCents=1e12;
const date=(v:unknown):v is string=>typeof v==="string"&&validPurchaseDate(v)&&v>="2000-01-01"&&v<="2199-12-31";
const cents=(v:unknown,min=0):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=maxCents;
const text=(v:unknown,n=180):v is string=>typeof v==="string"&&!!v.trim()&&v.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=(error:string)=>({ok:false as const,error});
export function cashCents(value:string):number|null{
 const s=value.trim().replace(",",".");
 if(!/^\d{1,11}(?:\.\d{1,2})?$/.test(s))return null;
 const [a,b=""]=s.split("."),n=Number(a)*100+Number(b.padEnd(2,"0"));
 return cents(n)?n:null;
}
export function cashDue(issue:string,days:number):string|null{
 if(!date(issue)||!Number.isSafeInteger(days)||days<0||days>730)return null;
 const s=new Date(Date.parse(issue+"T00:00:00Z")+days*86400000).toISOString().slice(0,10);
 return date(s)?s:null;
}
export type CashExpense={id:string;kind:"expense";label:string;basis:string;day:string;bucket:string;category:"supplier"|"labor"|"equipment"|"transport"|"other";net:number;cash:number};
export type CashAdvance={id:string;kind:"advance";label:string;basis:string;day:string;cash:number};
export type CashInvoice={id:string;kind:"invoice";label:string;basis:string;issue:string;days:number;gross:number;deduction:number;retention:number;release:string|null};
export type CashEvent=CashExpense|CashAdvance|CashInvoice;
export type CashDraft={name:string;openingDay:string;opening:number;events:CashEvent[]};
type Bucket={id:string;label:string;start:string|null;finish:string|null;knownNet:number;pendingRows:number;rowIds:string[]};
export function cashCostBasis(input:EstimateInput,plan:WorkPlan,key:string,revision:number,pending:number){
 if(!workPlanCurrent(plan,revision,key,pending)||input.revision!==revision||!key||key.startsWith("unknown:")||revision<1)return fail("Wybierz zapisany harmonogram zgodny z aktualną rewizją FULL i dokumentami.");
 const schedule=solveWorkPlan(plan);if(!schedule.ok)return schedule;
 const full=input.rows.filter(r=>r.applies_to.includes("full"));
 if(full.length!==plan.fullRowCount||new Set(full.map(r=>r.id)).size!==full.length)return fail("Zakres FULL jest niezgodny z harmonogramem.");
 const result=calculateEstimates(input).variants.full;
 const known=new Map(result.rows.map(r=>[r.row.id,Math.round(r.lineCost*100)]));
 if([...known.values()].some(n=>!cents(n)))return fail("Koszt poza zakresem kalkulatora.");
 const records:Bucket[]=[],assigned=new Set<string>();
 const add=(id:string,label:string,start:string|null,finish:string|null,rowIds:string[])=>{
  const knownNet=rowIds.reduce((s,id)=>s+(known.get(id)??0),0);
  records.push({id,label,start,finish,knownNet,pendingRows:rowIds.filter(id=>!known.has(id)).length,rowIds});
 };
 for(const t of schedule.tasks){
  const {sources,...task}=t.task,actual=attachWorkTask(task,input);
  if(!actual||actual.sources.length!==sources.length||actual.sources.some((a,i)=>Object.keys(a).some(k=>a[k as keyof typeof a]!==sources[i][k as keyof typeof a])))return fail("Źródła harmonogramu nie odpowiadają aktualnym pozycjom FULL.");
  for(const id of task.rowIds)assigned.add(id);
  add(task.id,task.name,t.startsOn,t.finishesOn,task.rowIds);
 }
 const unassigned=full.filter(r=>!assigned.has(r.id)).map(r=>r.id);
 if(unassigned.length)add("unassigned","Pozycje FULL nieprzypisane do harmonogramu",null,null,unassigned);
 add("extra","Wydatek poza kosztorysem (jawnie dodatkowy)",null,null,[]);
 if(records.some(r=>!cents(r.knownNet)))return fail("Suma kosztów przekracza zakres kalkulatora.");
 const knownNet=records.reduce((s,r)=>s+r.knownNet,0);
 if(!cents(knownNet))return fail("Suma kosztów przekracza zakres kalkulatora.");
 return {ok:true as const,buckets:records,knownNet,fullNet:result.directCost===null?null:Math.round(result.directCost*100),unassignedRows:unassigned.length,pendingRows:full.filter(r=>!known.has(r.id)).length,reviewIssues:result.issues.length,startsOn:schedule.startsOn,finishesOn:schedule.finishesOn};
}
type Basis=Extract<ReturnType<typeof cashCostBasis>,{ok:true}>;
type Movement={id:string;day:string;label:string;kind:"expense"|"advance"|"invoice"|"release";in:number;out:number};
export function solveCashFlow(raw:unknown,basis:Basis){
 if(!obj(raw)||!exact(raw,["name","openingDay","opening","events"])||!text(raw.name,150)||!date(raw.openingDay)||!cents(raw.opening)||!Array.isArray(raw.events)||raw.events.length>CASH_LIMIT)return fail("Uzupełnij nazwę, datę i kwotę salda początkowego oraz prawidłowe zdarzenia.");
 const events:CashEvent[]=[],ids=new Set<string>(),buckets=new Map(basis.buckets.map(b=>[b.id,b])),alloc=new Map<string,number>(),moves:Movement[]=[];
 let withheld=0,released=0,advances=0,deductions=0,grossInvoices=0,plannedNet=0;
 const move=(id:string,day:string,label:string,kind:Movement["kind"],income:number,out:number)=>moves.push({id,day,label,kind,in:income,out});
 for(const v of raw.events){
  if(!obj(v)||!text(v.id,100)||ids.has(v.id)||!text(v.label)||!text(v.basis,300))return fail("Zdarzenia muszą mieć unikalne ID, opis i podstawę.");
  ids.add(v.id);
  if(v.kind==="expense"){
   if(!exact(v,["id","kind","label","basis","day","bucket","category","net","cash"])||!date(v.day)||v.day<raw.openingDay||typeof v.bucket!=="string"||!buckets.has(v.bucket)||!["supplier","labor","equipment","transport","other"].includes(String(v.category))||!cents(v.cash,1)||!cents(v.net))return fail("Nieprawidłowy wydatek: data, przypisanie, kwota netto lub gotówka.");
   const e=v as CashExpense;alloc.set(e.bucket,(alloc.get(e.bucket)??0)+e.net);plannedNet+=e.net;move(e.id,e.day,e.label,"expense",0,e.cash);events.push(e);
  }else if(v.kind==="advance"){
   if(!exact(v,["id","kind","label","basis","day","cash"])||!date(v.day)||v.day<raw.openingDay||!cents(v.cash,1))return fail("Nieprawidłowa data lub kwota zaliczki.");
   const e=v as CashAdvance;advances+=e.cash;move(e.id,e.day,e.label,"advance",e.cash,0);events.push(e);
  }else if(v.kind==="invoice"){
   if(!exact(v,["id","kind","label","basis","issue","days","gross","deduction","retention","release"])||!date(v.issue)||v.issue<raw.openingDay||typeof v.days!=="number"||!cents(v.gross,1)||!cents(v.deduction)||!cents(v.retention)||v.deduction+v.retention>v.gross)return fail("Faktura wymaga daty, kwoty brutto i rozłącznych potrąceń nieprzekraczających faktury.");
   const due=cashDue(v.issue,v.days);if(!due||v.release!==null&&(!date(v.release)||v.release<=due||v.retention===0))return fail("Termin płatności lub zwrotu retencji jest nieprawidłowy (zwrot po płatności).");
   const e=v as CashInvoice;grossInvoices+=e.gross;deductions+=e.deduction;withheld+=e.retention;
   move(e.id,due,e.label,"invoice",e.gross-e.deduction-e.retention,0);
   if(e.release){released+=e.retention;move(e.id+":release",e.release,e.label+" · zwrot retencji","release",e.retention,0);}
   events.push(e);
  }else return fail("Nieznany rodzaj zdarzenia.");
 }
 // Advance deductions are charged once at invoice issue. Same-day advance receipt is not assumed available.
 let consumed=0;
 const invoices=events.filter((e):e is CashInvoice=>e.kind==="invoice").sort((a,b)=>a.issue.localeCompare(b.issue));
 for(const i of invoices){consumed+=i.deduction;const available=events.filter((e):e is CashAdvance=>e.kind==="advance"&&e.day<i.issue).reduce((s,e)=>s+e.cash,0);if(consumed>available)return fail("Odliczenia zaliczek przekraczają środki otrzymane przed wystawieniem faktury.");}
 if([withheld,released,advances,deductions,grossInvoices,plannedNet,...alloc.values()].some(v=>!Number.isSafeInteger(v)))return fail("Suma przekracza zakres kalkulatora.");
 moves.sort((a,b)=>a.day.localeCompare(b.day)||Number(b.out>0)-Number(a.out>0)||a.id.localeCompare(b.id));
 const daily:{day:string;in:number;out:number;minimum:number;balance:number}[]=[];
 let balance=raw.opening,peakDeficit=0,peakDay:string|null=null,totalIn=0,totalOut=0;
 for(const m of moves){
  let d=daily.at(-1);if(!d||d.day!==m.day){d={day:m.day,in:0,out:0,minimum:balance,balance};daily.push(d);}
  balance+=m.in-m.out;totalIn+=m.in;totalOut+=m.out;d.in+=m.in;d.out+=m.out;d.minimum=Math.min(d.minimum,balance);d.balance=balance;
  if(!Number.isSafeInteger(balance)||!Number.isSafeInteger(totalIn)||!Number.isSafeInteger(totalOut))return fail("Saldo przekracza zakres kalkulatora.");
  if(-balance>peakDeficit){peakDeficit=-balance;peakDay=m.day;}
 }
 const monthly:{month:string;in:number;out:number;minimum:number;balance:number}[]=[];
 for(const d of daily){let m=monthly.at(-1);if(!m||m.month!==d.day.slice(0,7)){m={month:d.day.slice(0,7),in:0,out:0,minimum:d.minimum,balance:d.balance};monthly.push(m);}m.in+=d.in;m.out+=d.out;m.minimum=Math.min(m.minimum,d.minimum);m.balance=d.balance;}
 const coverage=basis.buckets.map(b=>({...b,plannedNet:alloc.get(b.id)??0,delta:(alloc.get(b.id)??0)-b.knownNet}));
 const outsideSchedule=events.filter((e):e is CashExpense=>e.kind==="expense").filter(e=>{const b=buckets.get(e.bucket)!;return b.start!==null&&b.finish!==null&&(e.day<b.start||e.day>b.finish);}).map(e=>e.id);
 return {ok:true as const,moves,daily,monthly,totalIn,totalOut,closing:balance,peakDeficit,peakDay,withheld,released,unreleased:withheld-released,advances,deductions,unallocatedAdvance:advances-deductions,grossInvoices,plannedNet,coverage,outsideSchedule,uncoveredNet:coverage.filter(b=>b.id!=="extra").reduce((s,b)=>s+Math.max(0,-b.delta),0)};
}
