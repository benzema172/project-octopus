import { describe,expect,it } from "vitest";
import { compareMarketPrice,makeHypotheticalPrice,marketOpeningStats,marketCostTarget } from "../lib/tenders/market-comparison";
const synthetic=makeHypotheticalPrice({directCost:123456.78,overhead:0,profit:20,vatRate:23,source:"Synthetic test estimate",estimateRevision:1})!;
describe("private hypothetical market comparison",()=>{
  it("rounds the two calculations in grosz, no historical re-pricing",()=>{
    expect(synthetic).toMatchObject({net:148148.14,gross:182222.21});
    const b=makeHypotheticalPrice({directCost:100,overhead:20,profit:10,vatRate:23,source:"test"});
    expect(b).toMatchObject({net:132,gross:162.36});
  });
  it("compares opening prices and later awarding separately, with ties",()=>{
    const opening={sourceUrl:"https://example.test/opening",publishedAt:"2026-01-01",budgetGross:200000,offers:[{bidder:"A",gross:150000},{bidder:"B",gross:synthetic.gross},{bidder:"C",gross:190000}]};
    const result=compareMarketPrice(synthetic,opening,{sourceUrl:"https://example.test/award",publishedAt:"2026-01-02",outcome:"selected",bidder:"C",gross:190000});
    expect(result).toMatchObject({submittedOffersCount:3,hypotheticalRank:2,hypotheticalRankThrough:3,lowest:{delta:32222.21},award:{bidder:"C",delta:-7777.79}});
    expect(result.offers.map(x=>x.bidder)).toEqual(["A","B","C"]);
  });
  it("differentiates zero offers, absent data, unieważnienie and invalid precision",()=>{
    expect(compareMarketPrice(synthetic)).toMatchObject({submittedOffersCount:null,hypotheticalRank:null,lowest:null,award:null});
    expect(compareMarketPrice(synthetic,{sourceUrl:"https://example.test",publishedAt:"2026-01-01",budgetGross:0,offers:[]},{sourceUrl:"https://example.test",publishedAt:"2026-01-01",outcome:"cancelled"})).toMatchObject({submittedOffersCount:0,hypotheticalRank:1,budget:{deltaPercent:null},cancelled:true});
    expect(makeHypotheticalPrice({directCost:100.001,overhead:0,profit:20,vatRate:23,source:"test"})).toBeNull();
  });
});

describe("retrospective market cost targets",()=>{
  it("reproduces the cost threshold and 11-offer distribution of the opening comparison",()=>{
    const b=makeHypotheticalPrice({directCost:691601.79,overhead:0,profit:20,vatRate:23,source:"reference fixture"})!;
    const prices=[698000,839000,925000,945870,976620,1053455.91,1088600,1089780,1109078.88,1232323.75,1895709.21];
    const o={sourceUrl:"https://example.test/opening",publishedAt:"2026-12-23",budgetGross:485000,offers:prices.map((gross,i)=>({bidder:`Offer ${i+1}`,gross}))};
    expect(marketOpeningStats(o)).toMatchObject({count:11,lowest:698000,median:1053455.91,highest:1895709.21,second:839000,aboveBudget:11});
    expect(marketCostTarget(b,698000,10)).toMatchObject({maximumDirectCost:515890.61,requiredSaving:175711.18,requiredSavingPercent:25.41});
    const t=marketCostTarget(b,839000,10)!;
    expect(t.maximumDirectCost).toBeCloseTo(620103.47,2);
    expect(b.gross).toBe(1020804.24);
  });
  it("uses exact original rounding with both profit and overhead; maximum next cent fails",()=>{
    const b=makeHypotheticalPrice({directCost:100,overhead:12.34,profit:8,vatRate:23,source:"fixture"})!;
    for(const targetGross of [0.01,12.34,223.11,10000000]){
      const x=marketCostTarget(b,targetGross,17.33)!;
      expect(x.maximumDirectCost===0||makeHypotheticalPrice({...b,directCost:x.maximumDirectCost,profit:17.33})!.gross<=targetGross).toBe(true);
      expect(makeHypotheticalPrice({...b,directCost:Math.round(x.maximumDirectCost*100+1)/100,profit:17.33})!.gross).toBeGreaterThan(targetGross);
    }
  });
  it("handles missing and zero budget, even median, invalid offer precision and invalid rate",()=>{
    const o={sourceUrl:"https://example.test",publishedAt:"2026-12-23",budgetGross:null,offers:[{bidder:"A",gross:20.01},{bidder:"B",gross:10}]};
    expect(marketOpeningStats(o)).toMatchObject({median:15.01,second:20.01,aboveBudget:null});
    expect(marketOpeningStats({...o,offers:[]})).toBeNull();
    expect(marketOpeningStats({...o,offers:[{bidder:"A",gross:0}]})).toBeNull();
    expect(marketCostTarget(synthetic,100,101)).toBeNull();
    expect(marketCostTarget(synthetic,0,10)).toBeNull();
    expect(marketCostTarget(synthetic,1000000,10)!.headroom).toBeGreaterThan(0);
  });
});
