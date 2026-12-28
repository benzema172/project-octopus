import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {parseWeights,parseTokenizer,tokenIds,rank} from "../public/tender-sparse-v1/engine.mjs";
const get=async name=>{const b=await readFile(new URL("../public/tender-sparse-v1/"+name,import.meta.url));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);};
const w=parseWeights(await get("model.safetensors")),v=parseTokenizer(await get("tokenizer.json"));
const cases=JSON.parse(await readFile(new URL("../tests/fixtures/tender-sparse-synthetic-pl.json",import.meta.url),"utf8"));
let top1=0,top3=0,maxError=0;
for(const c of cases){
 assert.deepEqual(tokenIds(c.query,v),c.shimmerReference.ids);
 const rows=rank(c.query,c.documents.map((text,i)=>({id:String(i),text})),v,w);
 assert.deepEqual(rows.map(x=>+x.id),c.shimmerReference.rank);
 for(const x of rows)maxError=Math.max(maxError,Math.abs(x.score-c.shimmerReference.scores[+x.id]));
 if(+rows[0].id===c.expected)top1++;
 if(rows.slice(0,3).some(x=>+x.id===c.expected))top3++;
}
assert(maxError<1e-5,"different from pinned Python reference");
assert.equal(top1,11);assert.equal(top3,12);
// Hard negative: exact wording can rank negated work highest; never claim truth.
assert.equal(cases[0].shimmerReference.rank[0],2);
assert.equal(tokenIds("Тест",v),null);
console.log("Shimmer sparse actual PL synthetic: top1",top1+"/"+cases.length,"top3",top3+"/"+cases.length,"reference max Δ",maxError,"; negation hard negative intentionally not treated as fact.");
