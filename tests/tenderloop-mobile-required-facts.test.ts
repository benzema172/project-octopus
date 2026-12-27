import {describe,it,expect} from "vitest";
import {requiredFacts,summarizeRequiredFacts} from "../lib/tenders/required-facts";
const base={id:"a",title:"A",status:"new",source_url:"https://example.test/notice"};
describe("mobile summary and required facts use the same deadline evidence",()=>{
 it("a date-only official record is review, never a confirmed instant",()=>{const r=requiredFacts({...base,offer_deadline:"2026-12-29"});expect(r.date).toMatchObject({state:"review",date:"2026-12-29",label:"Data zapisana bez potwierdzonej godziny"});expect(r.complete).toBe(false);});
 it("invalid calendar or local zone-free time is not counted as known; valid offset is",()=>{const rows=[{...base,offer_deadline:"2026-02-31T12:00:00Z"},{...base,id:"b",offer_deadline:"2026-12-29T10:00:00"},{...base,id:"c",offer_deadline:"2026-12-29T10:00:00+01:00"},{...base,id:"d",offer_deadline:null}];const r=summarizeRequiredFacts(rows,4);expect(r.counts.date).toBe(3);expect(r.cases.map(c=>c.date.state)).toEqual(["review","review","known","missing"]);expect(r.cases[0].date.date).toBeUndefined();});
});
