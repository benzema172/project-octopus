import {expect,test} from "vitest";
import {marketPortfolio,type PortfolioCase,type PortfolioEvent} from "../lib/tenders/market-portfolio";
const cases:PortfolioCase[]=[{id:"a",title:"Łekno",buyer:"Gmina",source_url:"https://example.com/a"},{id:"b",title:"Gołańcz"},{id:"c",title:"Wysoka"}];
const d={sourceUrl:"https://example.com/source",publishedAt:"2026-12-23T12:05:00Z"};
const event=(tender_id:string,kind:string,detail:unknown):PortfolioEvent=>({tender_id,kind,detail});
const b=(gross:number)=>({gross,not_submitted:true,estimateRevision:2});
const o=(prices:number[],budgetGross:number|null)=>({...d,budgetGross,offers:prices.map(gross=>({bidder:"X",gross}))});
test("gross-only comparisons; tie rank differs from selected offer, median paired sample",()=>{
 const p=marketPortfolio(cases,[event("a","hypothetical_price_frozen",b(120)),event("a","market_opening_logged",o([100,120,140],100)),event("a","market_award_logged",{...d,outcome:"selected",bidder:"B",gross:140}),event("b","hypothetical_price_frozen",b(80)),event("b","market_opening_logged",o([100],null)),event("b","market_award_logged",{...d,outcome:"cancelled"})],false);
 expect(p.totals).toMatchObject({cases:2,benchmarks:2,openings:2,selected:1,cancelled:1,unknownAward:0,vsLowest:{n:2,value:0},vsBudget:{n:1,value:20},vsAward:{n:1,value:-14.29}});
 expect(p.rows[0]).toMatchObject({hypotheticalRank:2,hypotheticalRankThrough:3,award:{bidder:"B",gross:140},opening:{offerCount:3}});
});
test("invalid latest is unknown, no cross-scope case, no inference from status or earlier valid records",()=>{
 const p=marketPortfolio(cases,[event("a","market_award_logged",{...d,outcome:"selected",bidder:"B",gross:0}),event("a","market_award_logged",{...d,outcome:"selected",bidder:"B",gross:100}),event("a","hypothetical_price_frozen",{gross:100}),event("a","market_opening_logged",{...o([100],0),sourceUrl:"javascript:alert(0)"}),event("other-workspace","market_award_logged",{...d,outcome:"selected",bidder:"Y",gross:200})],true);
 expect(p.rows).toHaveLength(1);expect(p.rows[0]).toMatchObject({award:null,benchmark:null,opening:null,hypotheticalRank:null});expect(p.totals.unknownAward).toBe(1);expect(p.truncated).toBe(true);
});
test("known empty opening, zero budget and missing benchmark don't fabricate comparison",()=>{
 const p=marketPortfolio(cases,[event("a","market_opening_logged",o([],0)),event("a","hypothetical_price_frozen",b(100)),event("c","market_award_logged",{...d,outcome:"selected",bidder:"X",gross:20})],false);
 expect(p.rows[0]).toMatchObject({hypotheticalRank:1,vsBudget:null,vsLowest:null,opening:{offerCount:0,lowestGross:null,budgetGross:0}});expect(p.rows[1].vsAward).toBeNull();
});
test("a delayed historical opening and cancelled notice cannot replace more recently published official records",()=>{
 const old={...d,publishedAt:"2026-12-22T12:05:00Z"};
 const p=marketPortfolio(cases,[event("a","market_opening_logged",{...o([999],null),...old}),event("a","market_opening_logged",o([100,120],200)),event("a","market_award_logged",{...old,outcome:"cancelled"}),event("a","market_award_logged",{...d,outcome:"selected",bidder:"B",gross:120})],false);
 expect(p.rows[0]).toMatchObject({opening:{lowestGross:100,offerCount:2},award:{outcome:"selected",gross:120}});
});
