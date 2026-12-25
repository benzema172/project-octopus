import {describe,it,expect} from "vitest";
import {SUB_COSTS,validSubcontractPackages,evaluateSubcontractOffer,compareSubcontractPackage,snapshotSubScope,localWarsawDate,type SubcontractOffer,type SubcontractPackage} from "../lib/tenders/subcontractor-comparison";
import {calculateEstimates,type EstimateRow} from "../lib/tenders/estimates";
const row:EstimateRow={id:"r",label:"Kostka brukowa",reference:"P-1",unit:"m2",quantity:100,source:"boq",applies_to:["boq","design","full"],material:50,labor_hours:1,equipment:5,transport:3,disposal:2,other:0,pricing_state:"confirmed"};
const quote:SubcontractOffer={id:"a",bidder:"Firma A",source:"Oferta A 24.12.2026",amount:11070,priceType:"gross",vat:23,expires:"2027-01-05",coverage:"full",scopeNote:"Pełen zakres P-1; transport osobno",parts:Object.fromEntries(SUB_COSTS.map(k=>[k,k==="transport"?{mode:"separate",net:150,note:"Oferta przewozu 150 zł"}:{mode:"included",net:0,note:""}])) as SubcontractOffer["parts"],reviewed:true};
const packageOf=(offers:SubcontractOffer[]=[quote]):SubcontractPackage=>({id:"p",name:"Nawierzchnia",scope:[snapshotSubScope(row)],offers});
const estimate=(rows=[row],packages=[packageOf()])=>calculateEstimates({rows,labor_rate:30,overhead:0,profit:0,subcontractor_comparisons:packages});
describe("subcontractor offer scope comparison",()=>{
 it("normalizes explicit gross/VAT and net supplements without adding to existing cost",()=>{
  expect(evaluateSubcontractOffer(quote,"2026-12-25")).toMatchObject({baseNet:9000,extraNet:150,totalNet:9150,comparable:true});
  const result=estimate();
  expect(result.variants.full.pricedSubtotal).toBe(9000);
  expect(compareSubcontractPackage(packageOf(),[row],result,"2026-12-25")).toMatchObject({baseline:9000,lowest:9150,offers:[{delta:150,lowest:true}]});
 });
 it("does not rank partial, expired, unknown VAT/expiry, unreviewed, or unknown components",()=>{
  for(const q of [{...quote,coverage:"partial"},{...quote,expires:"2026-12-24"},{...quote,vat:null},{...quote,expires:null},{...quote,reviewed:false},{...quote,parts:{...quote.parts,transport:{mode:"unknown",net:0,note:""}}}]){
   expect(evaluateSubcontractOffer(q as SubcontractOffer,"2026-12-25").comparable).toBe(false);
  }
  expect(evaluateSubcontractOffer({...quote,expires:"2026-12-25"},"2026-12-25").comparable).toBe(true);
 });
 it("rejects duplicated quote/source and costs that would be counted twice, malformed enums",()=>{
  expect(validSubcontractPackages([packageOf([quote,{...quote,id:"b"}])])).toBe(false);
  expect(validSubcontractPackages([packageOf([{...quote,parts:{...quote.parts,transport:{mode:"included",net:150,note:""}}}])])).toBe(false);
  expect(validSubcontractPackages([packageOf([{...quote,coverage:["full"]} as unknown as SubcontractOffer])])).toBe(false);
  expect(estimate([row],[packageOf([quote,{...quote,id:"b"}])]).issues.some(x=>x.path==="subcontractor_comparisons")).toBe(true);
 });
 it("refuses comparison against changed or removed scope; JSONB property order irrelevant",()=>{
  const existing=packageOf();existing.scope=[{quantity:100,reference:"P-1",unit:"m2",label:"Kostka brukowa",id:"r"}];
  expect(compareSubcontractPackage(existing,[row],estimate(),"2026-12-25").stale).toBe(false);
  const changed={...row,quantity:101};
  expect(compareSubcontractPackage(existing,[changed],estimate([changed]),"2026-12-25")).toMatchObject({stale:true,baseline:null,lowest:null,offers:[{comparable:false,delta:null}]});
  expect(compareSubcontractPackage(existing,[],estimate([]),"2026-12-25").baseline).toBeNull();
 });
 it("prevents misleading own-cost delta for pending and overlapping rows",()=>{
  const pending={...row,pricing_state:"pending" as const};
  expect(compareSubcontractPackage(packageOf(),[pending],estimate([pending]),"2026-12-25").baseline).toBeNull();
  const second={...row,id:"r2"};const p={...packageOf(),scope:[snapshotSubScope(row),snapshotSubScope(second)]};
  expect(compareSubcontractPackage(p,[row,second],estimate([row,second],[p]),"2026-12-25")).toMatchObject({overlap:true,baseline:null});
 });
 it("ranks only comparable quotes, handles local date and ties",()=>{
  const b={...quote,id:"b",bidder:"Firma B",source:"Oferta B",amount:100,priceType:"net" as const,coverage:"partial" as const};
  const c={...quote,id:"c",bidder:"Firma C",source:"Oferta C",amount:9100,priceType:"net" as const};
  const r=compareSubcontractPackage(packageOf([quote,b,c]),[row],estimate(),"2026-12-25");
  expect(r.lowest).toBe(9150);expect(r.offers.map(x=>x.lowest)).toEqual([true,false,false]);
  expect(localWarsawDate(new Date("2026-12-24T23:30:00Z"))).toBe("2026-12-25");
 });
});
