import {describe,it,expect} from "vitest";
import {cashCents,cashDue,cashCostBasis,solveCashFlow,type CashDraft,type CashEvent} from "../lib/tenders/cash-flow";
import {buildWorkPlan,type WorkTaskInput} from "../lib/tenders/work-schedule";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const row=(s:string,quantity:number,confirmed=true):EstimateRow=>({id:s,label:"Robota "+s,reference:"PZT 1",document_revision:"R2",unit:"m",quantity,source:"boq",applies_to:["boq","design","full"],material:12,labor_hours:2,equipment:0,transport:0,disposal:0,other:0,pricing_state:confirmed?"confirmed":"pending"});
const input:EstimateInput={revision:7,rows:[row("A",60),row("B",50),row("C",1,false)],overhead:20,profit:25,labor_rate:30};
const task:WorkTaskInput={id:id(1),name:"Montaż A",rowIds:["A"],after:[],mode:"labor",crew:2,hours:8,rate:null,days:null,basis:"Ustalona praca"};
const review={name:"Plan testowy",start:"2027-01-04",target:null,weekdays:[1,2,3,4,5],excluded:["2027-01-06"],capacity:4,tasks:[task],revision:7,documentKey:"[]",confirmed:true};
const built=buildWorkPlan(review,input,"[]",id(99),"2026-12-26T10:00:00Z",id(100));
if(!built.ok)throw Error(built.error);
const plan=built.plan,basis=cashCostBasis(input,plan,"[]",7,0);
if(!basis.ok)throw Error(basis.error);
const common={basis:"Potwierdzony termin testowy"};
const events:CashEvent[]=[
 {...common,id:"adv",kind:"advance",label:"Zaliczka",day:"2027-01-02",cash:100000},
 {...common,id:"pay1",kind:"expense",label:"Materiał",day:"2027-01-05",bucket:id(1),category:"supplier",net:200000,cash:246000},
 {...common,id:"pay2",kind:"expense",label:"Robocizna",day:"2027-01-12",bucket:id(1),category:"labor",net:232000,cash:232000},
 {...common,id:"inv",kind:"invoice",label:"Faktura",issue:"2027-01-03",days:9,gross:700000,deduction:100000,retention:50000,release:"2027-03-01"},
];
const draft:CashDraft={name:"Scenariusz",openingDay:"2027-01-01",opening:50000,events};
describe("cash-flow scenario",()=>{
 it("binds exact saved schedule to direct net cost, never adds margin, exposes unassigned and unknown",()=>{
 expect(basis).toMatchObject({knownNet:792000,fullNet:null,unassignedRows:2,pendingRows:1,startsOn:"2027-01-04",finishesOn:"2027-01-14"});
 expect(basis.buckets).toMatchObject([{id:id(1),knownNet:432000,pendingRows:0},{id:"unassigned",knownNet:360000,pendingRows:1},{id:"extra",knownNet:0}]);
 expect(cashCostBasis(input,plan,"[]",8,0).ok).toBe(false);expect(cashCostBasis(input,plan,"[]",7,1).ok).toBe(false);
 expect(cashCostBasis({...input,rows:[row("A",61),...input.rows.slice(1)]},plan,"[]",7,0).ok).toBe(false);
 const reorder={...plan,tasks:plan.tasks.map(t=>({...t,sources:t.sources.map(s=>Object.fromEntries(Object.entries(s).reverse()) as typeof s)}))};
 expect(cashCostBasis(input,reorder,"[]",7,0).ok).toBe(true);
 });
 it("calculates advance once, retention release, intraday payout-first peak and cost gap",()=>{
 const r=solveCashFlow(draft,basis);expect(r.ok).toBe(true);if(!r.ok)throw Error(r.error);
 expect(r).toMatchObject({totalIn:700000,totalOut:478000,closing:272000,peakDeficit:328000,peakDay:"2027-01-12",unreleased:0,unallocatedAdvance:0,uncoveredNet:360000,plannedNet:432000});
 expect(r.daily.find(d=>d.day==="2027-01-12")).toMatchObject({out:232000,in:550000,minimum:-328000,balance:222000});
 expect(r.monthly).toEqual([{month:"2027-01",in:650000,out:478000,minimum:-328000,balance:222000},{month:"2027-03",in:50000,out:0,minimum:222000,balance:272000}]);
 expect(r.moves.filter(m=>m.day==="2027-01-12").map(m=>m.kind)).toEqual(["expense","invoice"]);
 expect(r.coverage[0].delta).toBe(0);
 });
 it("blocks malformed inputs, unavailable advance, double deductions, duplicate IDs and invalid retention date",()=>{
 const inv=events[3] as Extract<CashEvent,{kind:"invoice"}>;
 for(const bad of [
 {...draft,opening:NaN},{...draft,openingDay:"2027-01-03"},
 {...draft,events:[...events,events[0]]},
 {...draft,events:[...events.slice(0,3),{...inv,issue:"2027-01-02"}]},
 {...draft,events:[...events,{...inv,id:"second",issue:"2027-01-04"}]},
 {...draft,events:[...events.slice(0,3),{...inv,retention:650000}]},
 {...draft,events:[...events.slice(0,3),{...inv,release:"2027-01-12"}]},
 {...draft,events:[{...events[1],bucket:"missing"}]},
 {...draft,events:[{...events[1],cash:1.1}]},
 ])expect(solveCashFlow(bad,basis).ok).toBe(false);
 const r=solveCashFlow({...draft,events:[...events.slice(0,3),{...inv,release:null,deduction:50000}]},basis);
 expect(r).toMatchObject({ok:true,unreleased:50000,unallocatedAdvance:50000,totalIn:700000});
 });
 it("accepts only exact decimal cents and valid civil days",()=>{
 expect(cashCents("1,23")).toBe(123);expect(cashCents("0")).toBe(0);expect(cashCents("1.2")).toBe(120);
 for(const v of ["","-2","1.234","1e5","NaN","10000000001"])expect(cashCents(v)).toBeNull();
 expect(cashDue("2027-01-31",1)).toBe("2027-02-01");expect(cashDue("2028-02-28",1)).toBe("2028-02-29");expect(cashDue("2027-02-29",1)).toBeNull();
 });
});
