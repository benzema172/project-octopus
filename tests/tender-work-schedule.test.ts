import {describe,it,expect} from "vitest";
import {attachWorkTask,buildWorkPlan,duplicateWorkPlan,readWorkBook,solveWorkPlan,workPlanCurrent,WORK_SCHEDULE_KEY,type WorkTaskInput} from "../lib/tenders/work-schedule";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),actor=id(99),at="2026-12-26T10:00:00Z";
const row=(s:string,quantity:number,hours:number,confirmed=true):EstimateRow=>({id:s,label:"Robota "+s,reference:"PZT 1",document_revision:"R2",unit:"m",quantity,source:"boq",applies_to:["boq","full"],material:12,labor_hours:hours,equipment:0,transport:0,disposal:0,other:0,pricing_state:confirmed?"confirmed":"pending"});
const input:EstimateInput={revision:7,rows:[row("A",60,2),row("B",50,0,false),row("C",1,0,false),row("D",1,1)],overhead:20,profit:25,labor_rate:30};
const task=(i:number,patch:Partial<WorkTaskInput>):WorkTaskInput=>({id:id(i),name:"Aktywność "+i,rowIds:[],after:[],mode:"manual",crew:2,hours:8,rate:null,days:1,basis:"Ustalona praca",...patch});
const tasks=[task(1,{rowIds:["A"],mode:"labor",days:null}),task(2,{rowIds:["B"],mode:"production",crew:3,days:null,rate:10}),task(3,{rowIds:["C"],after:[id(1),id(2)],mode:"manual",crew:0,hours:0,days:3,basis:"Potwierdzona przerwa technologiczna"})];
const review={name:"Plan testowy",start:"2027-01-04",target:"2027-01-18",weekdays:[1,2,3,4,5],excluded:["2027-01-06"],capacity:4,tasks,revision:7,documentKey:"[]",confirmed:true};
describe("work schedule from saved FULL",()=>{
 it("binds labor and production to source, computes FS DAG CPM, holiday exception and conservative overload",()=>{
 const built=buildWorkPlan(review,input,"[]",actor,at,id(100));expect(built.ok).toBe(true);if(!built.ok)throw Error(built.error);
 const {plan,result}=built;expect(result).toMatchObject({totalDays:11,startsOn:"2027-01-04",finishesOn:"2027-01-19",targetMet:false,peakWorkers:5,overCapacityDays:5,assignedRows:3,unassignedRows:1});
 expect(result.tasks.map(t=>[t.task.id,t.days,t.float,t.critical,t.startsOn,t.finishesOn])).toEqual([[id(1),8,0,true,"2027-01-04","2027-01-14"],[id(2),5,3,false,"2027-01-04","2027-01-11"],[id(3),3,0,true,"2027-01-15","2027-01-19"]]);
 expect(result.tasks[0].calculatedHours).toBe(120);expect(result.tasks[0].reservedHoursPerDay).toBe(16);expect(result.load[0]).toMatchObject({workers:5,reservedHours:40,overCapacity:true});expect(result.load.some(d=>d.date==="2027-01-06")).toBe(false);expect(result.load.at(-1)).toMatchObject({workers:0,reservedHours:0});
 expect(plan.tasks[0].sources[0]).toMatchObject({id:"A",quantity:60,laborHours:2,reference:"PZT 1"});expect(plan.tasks[1].sources[0].laborHours).toBeNull();
 const book={schema:1 as const,plans:[plan]};expect(readWorkBook({[WORK_SCHEDULE_KEY]:book})).toEqual(book);expect(duplicateWorkPlan(book,{...plan,id:id(101)})).toBe(true);
 expect(workPlanCurrent(plan,7,"[]",0)).toBe(true);expect(workPlanCurrent(plan,8,"[]",0)).toBe(false);expect(workPlanCurrent(plan,7,"[]",1)).toBe(false);
 });
 it("rejects cycles, missing predecessor, duplicate row, unconfirmed hours, zero crew/rate and weekends",()=>{
 const bad=[{...review,tasks:[{...tasks[0],after:[id(3)]},tasks[1],tasks[2]]},{...review,tasks:[{...tasks[0],after:[id(55)]},tasks[1],tasks[2]]},{...review,tasks:[tasks[0],{...tasks[1],rowIds:["A"]},tasks[2]]},{...review,tasks:[{...tasks[0],rowIds:["B"]},tasks[1]]},{...review,tasks:[{...tasks[0],crew:0,hours:0}]},{...review,tasks:[{...tasks[1],rate:0}]},{...review,start:"2027-01-03"},{...review,excluded:["2027-01-04"]},{...review,revision:8},{...review,documentKey:"wrong"},{...review,weekdays:[]},{...review,tasks:[task(8,{days:2,crew:0,hours:0})]},{...review,confirmed:false}];
 for(const x of bad)expect(buildWorkPlan(x,input,"[]",actor,at,id(100)).ok).toBe(false);
 expect(attachWorkTask(task(5,{rowIds:["nonexistent"]}),input)).toBeNull();
 });
 it("validates saved historical evidence, workday calendar and distinct nonworking breaks",()=>{
 const built=buildWorkPlan({...review,weekdays:[1,3,5],excluded:[],target:null},input,"[]",actor,at,id(100));expect(built.ok).toBe(true);if(!built.ok)throw Error(built.error);
 expect(built.result.finishesOn).toBe("2027-01-27");expect(built.result.targetMet).toBeNull();
 const forged={...built.plan,tasks:[{...built.plan.tasks[0],sources:[{...built.plan.tasks[0].sources[0],laborHours:null}]},...built.plan.tasks.slice(1)]};
 expect(solveWorkPlan(forged).ok).toBe(false);expect(readWorkBook({[WORK_SCHEDULE_KEY]:{schema:1,plans:[forged]}})).toBeNull();
 expect(readWorkBook({[WORK_SCHEDULE_KEY]:{schema:1,plans:Array(6).fill(built.plan)}})).toBeNull();
 const long=buildWorkPlan({...review,tasks:[task(1,{days:1500,rowIds:["A"]}),task(2,{days:1,after:[id(1)]})]},input,"[]",actor,at,id(100));expect(long.ok).toBe(false);
 });
});
