import {describe,it,expect} from "vitest";
import {localSemanticItems,validateSemanticRows,SEMANTIC_BYTES,SEMANTIC_MAX_ITEMS} from "../lib/tenders/local-semantic";
describe("local semantic controls",()=>{
 it("bounds comparison to 100 and only sends selected title/reason fields",()=>{const items=localSemanticItems(Array.from({length:110},(_,i)=>({id:String(i),title:"A".repeat(2000),search_reason:"ok",notes:"private extra field"})));expect(items).toHaveLength(SEMANTIC_MAX_ITEMS);expect(items[0]).toEqual({id:"0",text:"A".repeat(1500)});expect(SEMANTIC_BYTES).toBe(15_267_870);});
 it("rejects foreign, duplicate, nonfinite and out-of-range model results",()=>{const ids=new Set(["a","b"]);expect(validateSemanticRows([{id:"a",score:0.1},{id:"b",score:0.5}],ids).map(r=>r.id)).toEqual(["b","a"]);for(const v of [[{id:"bad",score:0}],[{id:"a",score:Infinity}],[{id:"a",score:1.2}],[{id:"a",score:0},{id:"a",score:0}]])expect(()=>validateSemanticRows(v,ids)).toThrow();});
});

import {collectSemanticCandidates,SEMANTIC_MAX_CANDIDATES,type SemanticIndexPage} from "../lib/tenders/local-semantic";
describe("bounded full-filter semantic candidate reading",()=>{
 const asOf="2026-12-23T16:00:00Z";
 const page=(start:number,size:number,total:number,nextCursor:string|null):SemanticIndexPage=>({cases:Array.from({length:size},(_,i)=>({id:`item-${start+i}`,title:`Roboty ${start+i}`,search_reason:"opis",notes:"should never reach worker"})),total,asOf,nextCursor,hasMore:nextCursor!==null});
 it("starts at first page, preserves one snapshot, collects complete unique results across pages",async()=>{
  const calls:(string|null)[]=[],progress:number[]=[];
  const results=[page(0,100,231,"next1"),page(100,100,231,"next2"),page(200,31,231,null)];
  const signal=new AbortController().signal;
  const actual=await collectSemanticCandidates(async(cursor,s)=>{expect(s).toBe(signal);calls.push(cursor);return results[calls.length-1];},signal,n=>progress.push(n));
  expect(calls).toEqual([null,"next1","next2"]);expect(progress).toEqual([100,200,231]);expect(actual.complete).toBe(true);expect(actual.cases).toHaveLength(231);expect(actual.cases[0]).toEqual({id:"item-0",title:"Roboty 0",search_reason:"opis"});
 });
 it("marks partial when capped even without skipped pages",async()=>{let calls=0;const actual=await collectSemanticCandidates(async()=>page(calls*100,100,500,`next${++calls}`),new AbortController().signal,()=>{});expect(calls).toBe(3);expect(actual.cases).toHaveLength(SEMANTIC_MAX_CANDIDATES);expect(actual.complete).toBe(false);});
 it("flags overlapping records and count changes rather than overclaiming",async()=>{let calls=0;const a=await collectSemanticCandidates(async()=>++calls===1?page(0,2,4,"next"):page(1,2,3,null),new AbortController().signal,()=>{});expect(a.cases).toHaveLength(3);expect(a.complete).toBe(false);});
 it("rejects stale snapshot, repeated cursor, invalid oversized page, and cancellation",async()=>{for(const bad of [{...page(1,1,2,null),asOf:"2026-12-23T16:01:00Z"},page(1,1,2,"next"),page(1,101,103,null)]){let calls=0;await expect(collectSemanticCandidates(async()=>++calls===1?page(0,1,2,"next"):bad,new AbortController().signal,()=>{})).rejects.toThrow();}const ctrl=new AbortController();let n=0;await expect(collectSemanticCandidates(async()=>{n++;ctrl.abort();return page(0,1,1,null);},ctrl.signal,()=>{})).rejects.toThrow(/anulowany/);expect(n).toBe(1);});
 it("handles an empty verified index",async()=>{const a=await collectSemanticCandidates(async()=>page(0,0,0,null),new AbortController().signal,()=>{});expect(a.complete).toBe(true);expect(a.cases).toHaveLength(0);});
});
