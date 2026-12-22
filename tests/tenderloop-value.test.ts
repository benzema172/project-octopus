import {describe,expect,it} from "vitest";
import {classifyTenderValue,parseTenderValue,parseValueThresholds,positivePln,valueThresholds} from "../lib/tenders/value";
const verified={value_basis:"net" as const,value_kind:"official_estimate" as const,value_source_url:"https://example.test/notice",value_evidence:"SWZ pkt 4: wartość 500000 PLN netto",value_recorded_at:"2026-12-22T21:00:00Z"};
describe("Tender size evidence and thresholds",()=>{
  it("keeps equality in the lower tier and permits custom PLN thresholds",()=>{
    expect(classifyTenderValue({...verified,value_pln:"500000.00"})).toBe("$");
    expect(classifyTenderValue({...verified,value_pln:500000.01})).toBe("$$");
    expect(classifyTenderValue({...verified,value_pln:2000000})).toBe("$$");
    expect(classifyTenderValue({...verified,value_pln:2000000.01})).toBe("$$$");
    expect(classifyTenderValue({...verified,value_pln:1234},{value_low_max_pln:1234,value_mid_max_pln:5678})).toBe("$");
    expect(classifyTenderValue({...verified,value_pln:1234.01},{value_low_max_pln:1234,value_mid_max_pln:5678})).toBe("$$");
  });
  it("never turns wadium or incomplete provenance into a guessed tier",()=>{
    const wadiumOnly={wadium:15000};expect(classifyTenderValue(wadiumOnly as never)).toBeNull();
    expect(classifyTenderValue({value_pln:500000})).toBeNull();
    expect(classifyTenderValue({...verified,value_pln:null})).toBeNull();
    expect(classifyTenderValue({...verified,value_pln:500000,value_evidence:""})).toBeNull();
    expect(classifyTenderValue({...verified,value_pln:500000,value_source_url:"https://user:pass@example.test"})).toBeNull();
    expect(classifyTenderValue({...verified,value_pln:500000,value_kind:"buyer_budget"})).toBeNull();
  });
  it("validates scale and explicit recording of amount, basis, source and confirmation",()=>{
    const input={amount_pln:500000,basis:"net",kind:"official_estimate",source_url:"https://example.test/notice",evidence:"  pkt 4  ",confirmed:true};
    expect(parseTenderValue(input)).toMatchObject({amount_pln:500000,evidence:"pkt 4"});
    for(const patch of [{confirmed:false},{amount_pln:0},{amount_pln:-1},{amount_pln:1.999},{basis:"unknown"},{kind:"award"},{kind:"buyer_budget"},{source_url:"http://example.test"},{source_url:"https://x:y@example.test"},{evidence:""}])expect(parseTenderValue({...input,...patch})).toBeNull();
    expect(parseTenderValue({...input,kind:"buyer_budget",basis:"gross"})).toMatchObject({kind:"buyer_budget",basis:"gross"});
    expect(positivePln("1e5")).toBeNull();expect(positivePln("12,50")).toBeNull();expect(positivePln("12.50")).toBe(12.5);
    expect(parseValueThresholds({value_low_max_pln:1000,value_mid_max_pln:1000})).toBeNull();
    expect(parseValueThresholds({value_low_max_pln:9999,value_mid_max_pln:1000})).toBeNull();
    expect(valueThresholds(null)).toEqual({value_low_max_pln:500000,value_mid_max_pln:2000000});
  });
});
