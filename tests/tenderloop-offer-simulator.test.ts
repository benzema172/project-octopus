import {describe,it,expect} from "vitest";
import {simulateOffer,validOfferRates} from "../lib/tenders/offer-simulator";
import {calculateEstimates,type EstimateInput} from "../lib/tenders/estimates";
import {renderToStaticMarkup} from "react-dom/server";
import React from "react";
import TenderOfferSimulator from "../components/company/TenderOfferSimulator";

describe("readonly offer scenario",()=>{
 it("charges profit on cost plus overhead; not sales margin",()=>{
  expect(simulateOffer(1000,{overhead:10,profit:20,vat:23})).toMatchObject({direct:1000,overheadAmount:100,breakEvenNet:1100,profitAmount:220,net:1320,vatAmount:303.6,gross:1623.6,breakEvenGross:1353,profitMargin:220/1320*100});
 });
 it("reproduces Wiktor's Gołańcz benchmark",()=>{
  expect(simulateOffer(691601.79,{overhead:0,profit:20,vat:23})).toMatchObject({profitAmount:138320.36,net:829922.15,vatAmount:190882.09,gross:1020804.24});
 });
 it("rounds each component independently and handles zero",()=>{
  expect(simulateOffer(.05,{overhead:10,profit:10,vat:23})).toMatchObject({overheadAmount:.01,profitAmount:.01,net:.07,vatAmount:.02,gross:.09});
  expect(simulateOffer(0,{overhead:0,profit:0,vat:0})).toMatchObject({gross:0,profitMargin:null});
 });
 it("blocks missing, invalid, overflowing or unbounded values",()=>{
  const rates={overhead:10,profit:20,vat:23};
  for(const direct of [null,undefined,-1,NaN,Infinity,Number.MAX_SAFE_INTEGER])expect(simulateOffer(direct,rates)).toBeNull();
  for(const ratesBad of [{...rates,vat:101},{...rates,overhead:-1},{...rates,profit:NaN},{...rates,profit:1001}]){expect(validOfferRates(ratesBad)).toBe(false);expect(simulateOffer(1,ratesBad)).toBeNull();}
 });
 it("matches estimate base calculations, renders three variants, leaves input unchanged",()=>{
  const input:EstimateInput={rows:[{id:"1",label:"Koszt",quantity:1,unit:"szt",source:"boq",applies_to:["boq","full"],material:12.34,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed"}],labor_rate:30,overhead:12.5,profit:20};
  const before=JSON.stringify(input);const result=calculateEstimates(input),boq=result.variants.boq,sim=simulateOffer(boq.directCost,{overhead:input.overhead,profit:input.profit,vat:23});
  expect(sim?.net).toBe(boq.total);
  const html=renderToStaticMarkup(React.createElement(TenderOfferSimulator,{result,estimateOverhead:input.overhead,estimateProfit:input.profit,dirty:false}));expect(html).toContain("Próg rentowności");expect(html).toContain("Niepełny wariant");expect(html).toContain("Pełny zakres");expect(JSON.stringify(input)).toBe(before);
 });
});
