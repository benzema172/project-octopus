import {describe,it,expect} from "vitest";
import {resolveEstimateVariantTarget} from "../lib/tenders/variant-focus";
import type {EstimateVariant} from "../lib/tenders/estimates";
const rows=[
 {id:"a",label:"Kostka brukowa",applies_to:["boq","design","full"] as EstimateVariant[]},
 {id:"b",label:"Kostka brukowa",applies_to:["full"] as EstimateVariant[]},
 {id:"c",label:"Podbudowa",applies_to:["design","full"] as EstimateVariant[]}
];
describe("exact estimate variant focus",()=>{
 it("selects only the requested row in the target variant",()=>{
  for(const k of ["boq","design","full"] as const)expect(resolveEstimateVariantTarget(rows,k,"a")).toEqual({state:"present",id:"a",label:"Kostka brukowa"});
  expect(resolveEstimateVariantTarget(rows,"design","c")).toMatchObject({state:"present",id:"c"});
 });
 it("does not substitute similar labels when a row is absent",()=>{
  expect(resolveEstimateVariantTarget(rows,"boq","b")).toEqual({state:"absent",id:"b",label:"Kostka brukowa"});
  expect(resolveEstimateVariantTarget(rows,"full","b")).toMatchObject({state:"present"});
 });
 it("rejects ambiguous/deleted rows and preserves no-selection action",()=>{
  expect(resolveEstimateVariantTarget(rows,"boq",null)).toEqual({state:"none"});
  expect(resolveEstimateVariantTarget(rows,"full","missing")).toEqual({state:"missing",id:"missing"});
  expect(resolveEstimateVariantTarget([...rows,{...rows[0]}],"full","a")).toEqual({state:"missing",id:"a"});
 });
});
