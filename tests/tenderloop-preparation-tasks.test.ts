import {describe,it,expect,vi} from "vitest";
vi.mock("@/lib/tenders/preparation-tasks",()=>import("../lib/tenders/preparation-tasks"));
import {knownDate,preparationTasks,updatePreparation,assignPreparation} from "../lib/tenders/preparation-tasks";
import {renderToStaticMarkup} from "react-dom/server";
import {createElement} from "react";
import TenderPreparationTasks from "../components/company/TenderPreparationTasks";
const tender={offer_deadline:"2027-01-05T09:00:00+01:00",questions_deadline:null,site_visit_at:"2027-01-02T08:30:00+01:00",procedure_url:"https://example.com/tender",formal_checklist:{fit_scope:true,offer_record:{revision:1},qualification_matrix:{safe:true}}};
describe("preparation plan",()=>{
 it("derives only internal suggestions from actual deadline, leaves unknown official dates",()=>{
 const tasks=preparationTasks(tender);expect(tasks.find(t=>t.id==="formal")).toMatchObject({due:"2026-12-29T08:00:00.000Z",kind:"suggested",offset:7,source:"https://example.com/tender"});
 expect(tasks.find(t=>t.id==="questions")).toMatchObject({due:null,kind:"official"});
 expect(tasks.find(t=>t.id==="visit")).toMatchObject({due:"2027-01-02T07:30:00.000Z",kind:"official"});
 expect(knownDate("2026-02-30T09:00:00Z")).toBeNull();expect(knownDate("2026-01-01")).toBeNull();
 });
 it("marks changed deadline as review but preserves other reserved metadata",()=>{
 const saved=updatePreparation(tender,"formal","done")!;expect(saved.fit_scope).toBe(true);expect(saved.offer_record).toEqual({revision:1});expect(saved.qualification_matrix).toEqual({safe:true});
 expect(preparationTasks({...tender,formal_checklist:saved}).find(t=>t.id==="formal")?.status).toBe("done");
 expect(preparationTasks({...tender,offer_deadline:"2027-01-07T09:00:00+01:00",formal_checklist:saved}).find(t=>t.id==="formal")).toMatchObject({status:"review",stale:true});
 expect(updatePreparation(tender,"evil","done")).toBeNull();expect(updatePreparation(tender,"formal","sent")).toBeNull();
 });
 it("shows unknown and clear no submission in real panel SSR",()=>{
 const html=renderToStaticMarkup(createElement(TenderPreparationTasks,{tender,busy:false,canWrite:false,onSave:async()=>false}));
 expect(html).toContain("Termin nieustalony");expect(html).toContain("sugestia wewnętrzna");expect(html).toContain("nie wysyła oferty");expect(html).toContain("disabled");
 });
});

it("keeps assignment separate from stale deadline and task state; clear preserves audit metadata",()=>{
 const id="00000000-0000-4000-8000-000000000004",actor="00000000-0000-4000-8000-000000000005",at="2026-12-23T09:00:00Z";
 const saved=updatePreparation(tender,"formal","done")!;
 const changed={...tender,offer_deadline:"2027-01-07T09:00:00+01:00",formal_checklist:saved};
 const assigned=assignPreparation(changed,"formal",id,actor,at)!;
 const next={...changed,formal_checklist:assigned};
 expect(preparationTasks(next).find(t=>t.id==="formal")).toMatchObject({status:"review",stale:true,assignee:id});
 const completed=updatePreparation(next,"formal","done")!;
 expect(preparationTasks({...next,formal_checklist:completed}).find(t=>t.id==="formal")).toMatchObject({status:"done",stale:false,assignee:id});
 const cleared=assignPreparation({...next,formal_checklist:completed},"formal",null,actor,at)!;
 expect(preparationTasks({...next,formal_checklist:cleared}).find(t=>t.id==="formal")).toMatchObject({status:"done",assignee:null});
 expect(assignPreparation(tender,"evil",id,actor,at)).toBeNull();
 expect(assignPreparation(tender,"formal","not-a-member-id",actor,at)).toBeNull();
});
