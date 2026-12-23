import {describe,it,expect} from "vitest";
import {tokenIds,parseWeights,parseTokenizer,rank,encode,similarity,DIM,VOCAB_SIZE} from "../public/tender-semantic-v1/engine.mjs";
describe("static semantic engine",()=>{
 const vocab=new Map([["woda",11],["sieci",12],["robot",13],["##y",14],["l",15],[".",16]]);
 it("applies lowercase, accent stripping, WordPiece, unknown and bounded tokens",()=>{expect(tokenIds("WÓDA sieci ROBOTY.",vocab)).toEqual([11,12,13,14,16]);expect(tokenIds("unknown",vocab)).toEqual([100]);expect(tokenIds("woda ".repeat(600),vocab)).toHaveLength(512);});
 it("rejects malformed or oversized fixed-size artifacts before decoding",()=>{expect(()=>parseWeights(new ArrayBuffer(16))).toThrow();expect(()=>parseWeights(new ArrayBuffer(13_552_600))).toThrow();expect(()=>parseTokenizer(new ArrayBuffer(0))).toThrow();});
 it("normalizes learned table rows, computes bounded cosine, rejects duplicate inputs",()=>{const weights=new Int8Array(VOCAB_SIZE*DIM);weights[11*DIM]=8;weights[12*DIM]=4;weights[13*DIM+1]=10;expect(similarity(encode("woda",vocab,weights),encode("sieci",vocab,weights))).toBeCloseTo(1);expect(similarity(encode("woda",vocab,weights),encode("robot",vocab,weights))).toBe(0);expect(rank("woda",[{id:"b",text:"robot"},{id:"a",text:"sieci"}],vocab,weights).map(x=>x.id)).toEqual(["a","b"]);expect(()=>rank("woda",[{id:"a",text:"sieci"},{id:"a",text:"robot"}],vocab,weights)).toThrow();});
});
