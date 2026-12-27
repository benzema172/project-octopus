import {describe,it,expect} from "vitest";
import {quickDecisionActions,quickDecisionAllowed,hasQuickCaseVersion,type QuickDecisionCase} from "../components/company/tender-quick-decision";
const row:QuickDecisionCase={id:"case",title:"Wysoka",status:"new",updated_at:"2026-12-27T19:00:00Z"};
describe("TenderLoop quick decisions",()=>{
 it("only allows reversible pre-offer choices and formal step one, not detailed or submitted",()=>{expect(quickDecisionActions(row,true).map(x=>x.target)).toEqual(["formal","observed","rejected"]);expect(quickDecisionActions({...row,status:"observed"},true).map(x=>x.target)).toEqual(["formal","rejected"]);expect(quickDecisionActions({...row,status:"formal"},true).map(x=>x.target)).toEqual(["observed","rejected"]);for(const status of ["detailed","priced","submitted","archived","rejected"] as const)expect(quickDecisionActions({...row,status},true)).toEqual([]);});
 it("never changes from read-only, missing version or stale/malformed version",()=>{expect(quickDecisionActions(row,false)).toEqual([]);expect(quickDecisionActions({...row,updated_at:null},true)).toEqual([]);expect(hasQuickCaseVersion({...row,updated_at:"bad"})).toBe(false);expect(quickDecisionAllowed({...row,status:"submitted"},"formal",true)).toBe(false);});
});
