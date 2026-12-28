import {describe,it,expect} from "vitest";
import {WORKSPACE_VIEWS,TENDER_DETAIL_VIEWS,deadlineAgenda,compareOfferDeadline,canEstimate,approveDraftExit,tenderDecisionActions,tenderReviewAction} from "../components/company/tender-workspace-view";
const now=Date.parse("2026-12-22T11:00:00Z");
const tender=(id:string,title:string,status:"new"|"formal"|"archived"|"observed",data:Record<string,string>={})=>({id,title,status,...data});
describe("TenderLoop workspace navigation and deadlines",()=>{
  it("keeps independent main tabs and detail sections, with map first",()=>{
    expect(Object.keys(WORKSPACE_VIEWS)).toEqual(["overview","cases","kanban","mentions","deadlines","plans","scanner","detail"]);
    expect(Object.keys(TENDER_DETAIL_VIEWS)).toEqual(["decision","documents","questions","estimate","market","discussions"]);
  });
  it("sorts offers, questions and site visits by actual recorded dates, without inventing unknown dates",()=>{
    const records=[tender("u","Unknown","new",{offer_deadline:"bad"}),tender("a","A","formal",{offer_deadline:"2026-12-24T11:00:00Z",questions_deadline:"2026-12-22T13:00:00Z",site_visit_at:"2026-12-20T11:00:00Z"}),tender("b","B","observed",{offer_deadline:"2027-01-19T11:00:00Z"}),tender("c","C","archived",{offer_deadline:"2026-12-23T11:00:00Z"})];
    const agenda=deadlineAgenda(records,now);
    expect(agenda.upcoming.map(row=>[row.tenderId,row.kind])).toEqual([["a","questions"],["a","offer"]]);
    expect(agenda.later.map(row=>row.tenderId)).toEqual(["b"]);
    expect(agenda.past.map(row=>row.kind)).toEqual(["visit"]);
    expect(agenda.undated.map(row=>row.id)).toEqual(["u"]);
    expect(deadlineAgenda(records,now,true).upcoming.map(row=>row.tenderId)).toEqual(["a","c","a"]);
  });
  it("prioritises upcoming offers, then undated, then expired, without hiding any cases",()=>{
    const rows=[tender("a","A","new",{offer_deadline:"2026-12-18T11:00:00Z"}),tender("b","B","new"),tender("c","C","new",{offer_deadline:"2026-12-23T11:00:00Z"}),tender("d","D","new",{offer_deadline:"2027-01-01T11:00:00Z"})];
    expect(rows.sort((a,b)=>compareOfferDeadline(a,b,now)).map(row=>row.id)).toEqual(["c","d","b","a"]);
  });
  it("does not unlock detailed estimate on a new, observed or formally reviewed tender",()=>{
    expect(canEstimate("new")).toBe(false);expect(canEstimate("observed")).toBe(false);expect(canEstimate("formal")).toBe(false);
    expect(canEstimate("detailed")).toBe(true);expect(canEstimate("submitted")).toBe(true);
  });
});

it("restores mistaken closed decisions via proper stage and keeps a submitted archive closed",()=>{
 expect(tenderDecisionActions("rejected",{}).map(x=>x[0])).toEqual(["formal","observed"]);
 expect(tenderDecisionActions("archived",{}).map(x=>x[0])).toEqual(["observed"]);
 expect(tenderDecisionActions("archived",{offer_record:{revision:1}})).toEqual([]);
 expect(tenderDecisionActions("detailed",{}).map(x=>x[0])).toEqual(["priced","formal","observed"]);
});
it("only prompts when unsaved estimate is present and honors negative confirmation",()=>{let calls=0;const confirm=()=>{calls++;return false;};expect(approveDraftExit(false,confirm)).toBe(true);expect(calls).toBe(0);expect(approveDraftExit(true,confirm)).toBe(false);expect(calls).toBe(1);expect(approveDraftExit(true,()=>true)).toBe(true);});

it("keeps explicit acceptance phases and routes detailed work to the real next task",()=>{
 for(const phase of ["new","observed","formal","rejected","archived","submitted"] as const)expect(tenderReviewAction(phase,0,1)).toBeNull();
 expect(tenderReviewAction("detailed",0,0)).toMatchObject({view:"estimate",anchor:"tender-estimate-header",label:"Otwórz kosztorys",context:expect.stringContaining("Brak zapisanej wyceny")});
 expect(tenderReviewAction("detailed",2,3)).toMatchObject({view:"documents",anchor:"tender-clarification-queue",label:"Sprawdź odpowiedzi (3)"});
 expect(tenderReviewAction("priced",2,0)).toMatchObject({view:"estimate",label:"Sprawdź kosztorys"});
 expect(tenderReviewAction("detailed",2,null)).toMatchObject({view:"estimate",label:"Sprawdź kosztorys"});
 expect(tenderDecisionActions("detailed",{}).map(a=>a[0])).toEqual(["priced","formal","observed"]);
});
