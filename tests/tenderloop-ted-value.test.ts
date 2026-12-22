import {describe,expect,it} from "vitest";
import {tedProcedureEstimate,tedValuePatch} from "../lib/tenders/ted-value";
import {classifyTenderValue} from "../lib/tenders/value";
describe("TenderLoop official TED procedure estimate",()=>{
 it("accepts actual scalar PLN response and retains basis/evidence",()=>{
 const raw={"estimated-value-proc":"8059150.07","estimated-value-cur-proc":"PLN"};
 const value=tedProcedureEstimate(raw);expect(value).toBe(8059150.07);
 const patch=tedValuePatch(value,"https://ted.europa.eu/pl/notice/-/detail/885017-2026",new Date("2026-12-22T22:15:00Z"));
 expect(patch).toMatchObject({value_pln:8059150.07,value_basis:"net",value_kind:"official_estimate"});expect(classifyTenderValue(patch!)).toBe("$$$");
 });
 it.each([{ "estimated-value-proc":"1000","estimated-value-cur-proc":"EUR"},{"estimated-value-lot":"1000","estimated-value-cur-lot":"PLN"},{"estimated-value-proc":["1000"],"estimated-value-cur-proc":"PLN"},{"estimated-value-proc":"1000","estimated-value-cur-proc":["PLN"]},{"estimated-value-proc":"0","estimated-value-cur-proc":"PLN"}])("does not infer mixed currency, lot or malformed values",raw=>expect(tedProcedureEstimate(raw)).toBeNull());
 it("rejects non-official URL",()=>expect(tedValuePatch(1000,"https://example.com/notice/1",new Date())).toBeNull());
});
