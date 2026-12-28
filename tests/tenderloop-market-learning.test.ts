import {describe,it,expect} from "vitest";
import {marketResultLearning} from "../lib/tenders/market-learning";
import {makeHypotheticalPrice} from "../lib/tenders/market-comparison";
import {marketPortfolio} from "../lib/tenders/market-portfolio";
const deadline="2026-12-23T09:00:00Z",published="2026-12-23T10:08:08Z",recorded="2026-12-23T10:30:00Z";
const price=makeHypotheticalPrice({directCost:691601.79,overhead:0,profit:20,vatRate:23,source:"Wariant FULL · rewizja 1",estimateRevision:1})!;
const b={created_at:"2026-12-22T19:31:00Z",detail:{...price,not_submitted:true,offer_deadline:deadline}};
const actual=[698000,839000,925000,945870,976620,1053455.91,1088600,1089780,1109078.88,1232323.75,1895709.21];
const opening={created_at:recorded,detail:{sourceUrl:"https://platformazakupowa.pl/file/get_new/942f3bb4550c060e3947fc30c7c3a511.pdf",publishedAt:published,budgetGross:485000,offers:actual.map((gross,i)=>({bidder:"Fixture "+i,gross}))}};
describe("learning from signed chronology and market results",()=>{
 it("uses actual Gołańcz opening figures without inferring competitor costs; benchmark chronology fixture is synthetic",()=>{
  const r=marketResultLearning(b,[opening],[],false);
  expect(price.gross).toBe(1020804.24);
  expect(r).toMatchObject({status:"pre_result",eligible:true,review:"within_market",distribution:{count:11,lowest:698000,median:1053455.91,highest:1895709.21,aboveBudget:11},medianTarget:{requiredSaving:0}});
  expect(r.minimumTarget?.requiredSaving).toBeGreaterThan(200000);
  expect(r.budgetTarget?.requiredSaving).toBeGreaterThan(r.minimumTarget!.requiredSaving);
 });
 it("excludes retrospective, incomplete, unverified and stale source chronology",()=>{
  expect(marketResultLearning({...b,created_at:recorded},[opening],[],false).status).toBe("retrospective");
  expect(marketResultLearning({...b,created_at:deadline},[opening],[],false).status).toBe("retrospective");
  expect(marketResultLearning({...b,created_at:"2026-12-22"},[opening],[],false).status).toBe("unknown");
  expect(marketResultLearning(b,[opening],[],true).status).toBe("partial");
  expect(marketResultLearning({...b,detail:{...b.detail,gross:1}},[opening],[],false).status).toBe("unknown");
  expect(marketResultLearning(b,[{...opening,created_at:"2026-12-23T08:00:00Z"}],[],false).status).toBe("unknown");
  expect(marketResultLearning(b,[{...opening,detail:{...opening.detail,publishedAt:"2026-12-23T08:00:00Z"}}],[],false).status).toBe("unknown");
  expect(marketResultLearning(b,[{...opening,detail:{...opening.detail,offers:[null]}}],[],false).distribution).toBeNull();
 });
 it("earlier source result defeats a later recorded correction and excludes leakage",()=>{
  const earlier={...opening,detail:{...opening.detail,publishedAt:"2026-12-22T18:00:00Z"}};
  const r=marketResultLearning(b,[opening,earlier],[],false);
  expect(r.status).toBe("retrospective");expect(r.eligible).toBe(false);
 });
 it("separates cancellation, missing records and price rank from award",()=>{
  expect(marketResultLearning(null,[opening],[],false).status).toBe("no_benchmark");
  expect(marketResultLearning(b,[],[],false).status).toBe("no_result");
  const award={created_at:"2026-12-24T11:00:00Z",detail:{outcome:"cancelled",sourceUrl:"https://example.test/award",publishedAt:"2026-12-24T10:00:00Z"}};
  const r=marketResultLearning(b,[opening],[award],false);expect(r.cancelled).toBe(true);expect(r.eligible).toBe(true);
 });
 it("keeps descriptive sample separate from independent learning cohort",()=>{
  const cases=[{id:"a",title:"A"},{id:"b",title:"B"},{id:"c",title:"C"}];
  const events=[{...b,tender_id:"a",kind:"hypothetical_price_frozen"},{...opening,tender_id:"a",kind:"market_opening_logged"},{...b,created_at:recorded,tender_id:"b",kind:"hypothetical_price_frozen"},{...opening,tender_id:"b",kind:"market_opening_logged"},{...opening,tender_id:"c",kind:"market_opening_logged"}];
  const p=marketPortfolio(cases,events,false);
  expect(p.rows[0]).toMatchObject({hypotheticalRank:6,hypotheticalRankThrough:6,vsMedian:-3.1,vsLowest:46.25,vsBudget:110.48});
  expect(p.learningSummary).toMatchObject({eligible:1,excluded:2,vsMedian:{n:1,value:-3.1},vsLowest:{n:1,value:46.25}});
  expect(p.totals.vsLowest.n).toBe(2);
  expect(marketPortfolio(cases,events,true).learningSummary.eligible).toBe(0);
 });
});

import {verifiedLearningCostBasis} from "../lib/tenders/market-learning";
it("reconciles all own FULL cost components only against the exact saved revision",()=>{
 const snapshot={labor_rate:30,overhead:0,profit:0,rows:[{id:"one",label:"Pełna pozycja",unit:"m",quantity:2,source:"boq",applies_to:["boq","design","full"],material:50,labor_hours:1,equipment:20,transport:10,disposal:5,other:1}]};
 const frozen={not_submitted:true,estimateRevision:2,directCost:232};
 const basis=verifiedLearningCostBasis(frozen,{revision:2,snapshot});
 expect(basis).toMatchObject({revision:2,directCost:232,cost:{material:100,labor:60,equipment:40,transport:20,disposal:10,other:2,rounding:0}});
 expect(verifiedLearningCostBasis(frozen,{revision:3,snapshot})).toBeNull();
 expect(verifiedLearningCostBasis({...frozen,directCost:231},{revision:2,snapshot})).toBeNull();
 expect(verifiedLearningCostBasis(frozen,{revision:2,snapshot:{...snapshot,rows:[{...snapshot.rows[0],pricing_state:"pending"}]}})).toBeNull();
});
