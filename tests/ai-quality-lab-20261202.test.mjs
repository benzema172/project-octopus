import {describe,expect,it} from "vitest";
import {evaluateBenchmark} from "../scripts/ai-quality-lab-core.mjs";
describe("AI Quality Lab benchmark",()=>{
 it("counts reference fields across 100 synthetic cases and separates unavailable cost",()=>{
  const rows=Array.from({length:100},(_,i)=>({documentId:String(i),model:"fixture",humanVerified:true,expected:{amount:i,unit:"PLN"},actual:{amount:i,unit:i===0?"EUR":"PLN"},requiresHuman:i===0,latencyMs:10}));
  const [r]=evaluateBenchmark(rows);
  expect(r.minimum100DocumentsMet).toBe(true);
  expect(r.fieldAccuracy).toBe(.995);
  expect(r.requiresHumanRate).toBe(.01);
  expect(r.totalCostPln).toBeNull();
 });
 it("rejects duplicated and unverified cases",()=>{
  const row={documentId:"1",model:"m",humanVerified:true,expected:{x:1},actual:{x:1}};
  expect(()=>evaluateBenchmark([row,row])).toThrow();
  expect(()=>evaluateBenchmark([{...row,humanVerified:false}])).toThrow();
  expect(evaluateBenchmark([row])[0].minimum100DocumentsMet).toBe(false);
 });
});
