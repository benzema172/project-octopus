import {describe,it,expect} from "vitest";
import {draftScope,canonicalDraft,estimateDraftHash,validateEstimateDraft,matchesDraft} from "../lib/tenders/estimate-autosave";
import type {LocalEstimateDraft} from "../lib/tenders/estimate-autosave";
const payload:LocalEstimateDraft={estimate:{rows:[],labor_rate:30,overhead:0,profit:0,revision:2},row:null,scope:"",scopeSource:"",acceptCosts:false,tab:"full"};
describe("local estimate recovery identity",()=>{
 it("binds browser draft to each exact scope without delimiter collisions",()=>{
  expect(draftScope("a|b","c","d")).not.toBe(draftScope("a","b|c","d"));
  expect(draftScope("a","b","c")).not.toBe(draftScope("a","x","c"));
  expect(draftScope("a","b","c")).not.toBe(draftScope("x","b","c"));
  expect(draftScope("a","b","c")).not.toBe(draftScope("a","b","x"));
  expect(()=>draftScope("","b","c")).toThrow();
 });
 it("canonicalizes nested key order but preserves row order and values",async()=>{
  const reordered={revision:2,profit:0,overhead:0,labor_rate:30,rows:[]};
  const hash=await estimateDraftHash(payload.estimate);
  expect(hash).toEqual(await estimateDraftHash(reordered));
  expect(hash).not.toEqual(await estimateDraftHash({...reordered,labor_rate:32}));
  expect(canonicalDraft([{b:1,a:2},{a:3}])).not.toEqual(canonicalDraft([{a:3},{a:2,b:1}]));
  expect(matchesDraft({hash,revision:2},hash,2)).toBe(true);
  expect(matchesDraft({hash,revision:2},hash,3)).toBe(false);
  expect(matchesDraft({hash,revision:2},"0".repeat(64),2)).toBe(false);
 });
 it("permits unfinished new row and partial estimates, rejects corrupt data",()=>{
  const row={id:"new",label:"",unit:"",quantity:0,source:"added",applies_to:["full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"pending"};
  expect(validateEstimateDraft(payload,2)).toBe(true);
  expect(validateEstimateDraft({...payload,row},2)).toBe(true);
  expect(validateEstimateDraft({...payload,row:{...row,quantity:null}},2)).toBe(false);
  expect(validateEstimateDraft({...payload,estimate:{...payload.estimate,labor_rate:-5}},2)).toBe(false);
  expect(validateEstimateDraft({...payload,tab:"fake"},2)).toBe(false);
  expect(validateEstimateDraft(payload,3)).toBe(false);
 });
});
