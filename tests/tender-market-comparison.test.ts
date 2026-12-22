import { describe,expect,it } from "vitest";
import { compareMarketPrice,makeHypotheticalPrice } from "../lib/tenders/market-comparison";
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
