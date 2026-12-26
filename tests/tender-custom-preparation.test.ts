import {describe,it,expect} from "vitest";
import {changeCustomTask,customTaskView,readCustomBook,invalidateCustomDependencies,CUSTOM_PREP_KEY,civilDay} from "../lib/tenders/custom-preparation";
import {updatePreparation} from "../lib/tenders/preparation-tasks";
const actor="10000000-0000-4000-8000-000000000001",id=(n:number)=>"custom:10000000-0000-4000-8000-"+String(n).padStart(12,"0"),at="2026-12-26T08:00:00Z";
const base={status:"formal",offer_deadline:"2027-01-04T23:30:00Z",revision_key:"v1",formal_checklist:{safe:true,swz_document_tasks:{x:true}} as Record<string,unknown>};
const draft=(label:string,after:string[]=[])=>({label,after,due:"2027-01-05",minutes:90,assignee:null});
function apply(t:typeof base,op:unknown,n=1):typeof base{const next=changeCustomTask(t,op,actor,at,id(n));expect(next).not.toBeNull();return {...t,formal_checklist:{...t.formal_checklist,[CUSTOM_PREP_KEY]:next!.book}};}
describe("internal dependent preparation tasks",()=>{
 it("validates graph, real Warsaw dates, workload, cycles, duplicate IDs and dependency order",()=>{
  const a=apply(base,{kind:"create",task:draft("A",["formal"])});
  const b=apply(a,{kind:"create",task:draft("B",[id(1)])},2);
  expect(customTaskView(b)?.tasks.map(x=>x.blocked)).toEqual([["formal"],[id(1)]]);
  for(const op of [{kind:"status",id:id(2),status:"done"},{kind:"edit",id:id(1),task:draft("Cycle",[id(2)])},{kind:"edit",id:id(1),task:draft("Self",[id(1)])},{kind:"delete",id:id(1)},{kind:"create",task:draft("Unknown",[id(9)])},{kind:"create",task:{...draft("Late"),due:"2027-01-06"}},{kind:"create",task:{...draft("Bad"),minutes:-1}},{kind:"create",task:{...draft("Bad"),due:"2027-02-30"}},{kind:"status",id:id(1),status:["done"]}])expect(changeCustomTask(b,op,actor,at,id(3))).toBeNull();
  expect(changeCustomTask(b,{kind:"create",task:draft("Duplicate")},actor,at,id(2))).toBeNull();
  expect(civilDay("2027-02-29")).toBe(false);
 });
 it("transitively invalidates fixed reopening/recompletion and custom edits, preserves other metadata",()=>{
  let t=apply(base,{kind:"create",task:draft("A",["formal"])});
  t=apply(t,{kind:"create",task:draft("B",[id(1)])},2);
  t={...t,formal_checklist:updatePreparation(t,"formal","done")!};
  t=apply(t,{kind:"status",id:id(1),status:"done"});
  t=apply(t,{kind:"status",id:id(2),status:"done"});
  expect(customTaskView(t)?.tasks.map(x=>x.effective)).toEqual(["done","done"]);
  const reopened=invalidateCustomDependencies(t,updatePreparation(t,"formal","open")!,"formal",actor,at);
  t={...t,formal_checklist:reopened};t={...t,formal_checklist:updatePreparation(t,"formal","done")!};
  expect(customTaskView(t)?.tasks.map(x=>x.effective)).toEqual(["review","review"]);
  expect(t.formal_checklist.swz_document_tasks).toEqual({x:true});
  t=apply(t,{kind:"status",id:id(1),status:"done"});t=apply(t,{kind:"status",id:id(2),status:"done"});
  t=apply(t,{kind:"edit",id:id(1),task:draft("A2",["formal"])});
  expect(customTaskView(t)?.tasks.map(x=>x.effective)).toEqual(["review","review"]);
 });
 it("marks changed source or deadline and normalizes stale completions before any subsequent save",()=>{
  const t=apply(apply(base,{kind:"create",task:draft("A")}),{kind:"status",id:id(1),status:"done"});
  const changed={...t,revision_key:"v2",offer_deadline:"2027-01-03T08:00:00Z"};
  expect(customTaskView(changed)).toMatchObject({stale:true,tasks:[{effective:"review"}]});
  expect(changeCustomTask(changed,{kind:"status",id:id(1),status:"done"},actor,at,id(2))).toBeNull();
  const next=apply(changed,{kind:"create",task:{...draft("B"),due:null}},2);
  expect(readCustomBook(next)?.tasks.map(x=>x.status)).toEqual(["review","open"]);
  expect(customTaskView({...next,revision_key:"v1"})?.tasks[0].effective).toBe("review");
  expect(readCustomBook({...t,formal_checklist:{[CUSTOM_PREP_KEY]:{schema:1,tasks:[]}}})).toBeNull();
 });
});
