import {describe,it,expect} from "vitest";
import {localSemanticItems,validateSemanticRows,SEMANTIC_BYTES,SEMANTIC_MAX_ITEMS} from "../lib/tenders/local-semantic";
describe("local semantic controls",()=>{
 it("bounds comparison to 100 and only sends selected title/reason fields",()=>{const items=localSemanticItems(Array.from({length:110},(_,i)=>({id:String(i),title:"A".repeat(2000),search_reason:"ok",notes:"private extra field"})));expect(items).toHaveLength(SEMANTIC_MAX_ITEMS);expect(items[0]).toEqual({id:"0",text:"A".repeat(1500)});expect(SEMANTIC_BYTES).toBe(15_267_870);});
 it("rejects foreign, duplicate, nonfinite and out-of-range model results",()=>{const ids=new Set(["a","b"]);expect(validateSemanticRows([{id:"a",score:0.1},{id:"b",score:0.5}],ids).map(r=>r.id)).toEqual(["b","a"]);for(const v of [[{id:"bad",score:0}],[{id:"a",score:Infinity}],[{id:"a",score:1.2}],[{id:"a",score:0},{id:"a",score:0}]])expect(()=>validateSemanticRows(v,ids)).toThrow();});
});
