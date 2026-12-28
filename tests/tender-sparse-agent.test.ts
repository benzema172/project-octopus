import {describe,it,expect} from "vitest";
import {validateSparseRows,compareModelRanks,SPARSE_MODEL_BYTES,sparseBatchItems,SPARSE_MAX_ITEMS} from "../lib/tenders/local-agent-sparse";
import {distinctLocalDocumentRows,collectLocalDocumentPassages} from "../lib/tenders/local-document-semantic";
describe("independent local sparse verification",()=>{
 it("validates bounded provider-free worker results, not cosine",()=>{
  const ids=new Set(["a","b"]);expect(validateSparseRows([{id:"a",score:7.999},{id:"b",score:0}],ids)).toEqual([{id:"a",score:7.999},{id:"b",score:0}]);
  for(const rows of [[{id:"x",score:1}],[{id:"a",score:-1}],[{id:"a",score:NaN}],[{id:"a",score:1},{id:"a",score:0}]])expect(()=>validateSparseRows(rows,ids)).toThrow();
  expect(SPARSE_MODEL_BYTES).toBe(33579976);
 });
 it("partitions a 1200-item snapshot without dropping or repeating candidates",()=>{
  const items=Array.from({length:SPARSE_MAX_ITEMS},(_,i)=>({id:String(i),text:"test"}));
  const batches=Array.from({length:12},(_,i)=>sparseBatchItems(items,i*100));
  expect(batches.every(b=>b.length===100)).toBe(true);expect(batches.flat()).toEqual(items);
  expect(sparseBatchItems(items.slice(0,151),100)).toHaveLength(51);
 });
 it("deduplicates source identities without converting second model scores",()=>{
  const selection=collectLocalDocumentPassages([{id:"d1",title:"SWZ",version:2,content_excerpt:"Wykonać nową instalację wody.",source_url:null}]);
  const first=selection.passages[0];selection.passages.push({...first,id:"2"},{...first,id:"3",documentId:"d2"});
  expect(distinctLocalDocumentRows(selection,[{id:"2",score:8},{id:first.id,score:7},{id:"3",score:6},{id:"missing",score:5}])).toEqual([{id:"2",score:8},{id:"3",score:6}]);
 });
 it("compares positions independently, never equates scores and excludes zero sparse relevance",()=>{
  const r=compareModelRanks([{id:"a",score:.8},{id:"b",score:.7}],[{id:"b",score:8},{id:"c",score:3},{id:"a",score:0}]);
  expect(r).toEqual({agreement:1,denseTop:2,sparseTop:2,items:[{id:"a",denseRank:1,sparseRank:null},{id:"b",denseRank:2,sparseRank:1},{id:"c",denseRank:null,sparseRank:2}]});
 });
});
