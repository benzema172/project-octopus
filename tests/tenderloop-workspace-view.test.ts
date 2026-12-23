import {describe,it,expect} from "vitest";
import {WORKSPACE_VIEWS,TENDER_DETAIL_VIEWS,deadlineAgenda,compareOfferDeadline,canEstimate} from "../components/company/tender-workspace-view";
const now=Date.parse("2026-12-22T11:00:00Z");
const tender=(id:string,title:string,status:"new"|"formal"|"archived"|"observed",data:Record<string,string>={})=>({id,title,status,...data});
describe("TenderLoop workspace navigation and deadlines",()=>{
  it("keeps independent main tabs and detail sections, with map first",()=>{
    expect(Object.keys(WORKSPACE_VIEWS)).toEqual(["overview","cases","deadlines","plans","scanner","detail"]);
    expect(Object.keys(TENDER_DETAIL_VIEWS)).toEqual(["decision","documents","questions","estimate","market"]);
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
