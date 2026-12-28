import {describe,it,expect} from "vitest";
import {validateSparseRows,compareModelRanks,SPARSE_MODEL_BYTES} from "../lib/tenders/local-agent-sparse";
describe("independent local sparse verification",()=>{
 it("validates bounded provider-free worker results, not cosine",()=>{
  const ids=new Set(["a","b"]);expect(validateSparseRows([{id:"a",score:7.999},{id:"b",score:0}],ids)).toEqual([{id:"a",score:7.999},{id:"b",score:0}]);
  for(const rows of [[{id:"x",score:1}],[{id:"a",score:-1}],[{id:"a",score:NaN}],[{id:"a",score:1},{id:"a",score:0}]])expect(()=>validateSparseRows(rows,ids)).toThrow();
  expect(SPARSE_MODEL_BYTES).toBe(33579976);
 });
 it("compares positions independently, never equates scores and excludes zero sparse relevance",()=>{
  const r=compareModelRanks([{id:"a",score:.8},{id:"b",score:.7}],[{id:"b",score:8},{id:"c",score:3},{id:"a",score:0}]);
  expect(r).toEqual({agreement:1,denseTop:2,sparseTop:2,items:[{id:"a",denseRank:1,sparseRank:null},{id:"b",denseRank:2,sparseRank:1},{id:"c",denseRank:null,sparseRank:2}]});
 });
});
