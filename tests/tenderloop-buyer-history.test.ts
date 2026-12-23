import {describe,it,expect} from "vitest";
import {buyerHistory} from "../lib/tenders/buyer-history";
const a={id:"a",title:"A",buyer:"Gmina",status:"new",source_url:"https://example.com/a"};
const b={...a,id:"b",title:"B"};
const award={outcome:"selected",sourceUrl:"https://example.com/outcome",publishedAt:"2026-12-22T10:00:00Z",bidder:"Test",gross:120};
describe("exact buyer history",()=>{
 it("excludes current and different name",()=>{const r=buyerHistory("Gmina","a",[a,b,{...b,id:"c",buyer:"GMINA"}],[],1);expect(r.cases.map(c=>c.id)).toEqual(["b"]);expect(r.total).toBe(1);});
 it("uses only latest saved event per case and refuses stale fallback",()=>{const r=buyerHistory("Gmina","a",[b],[{tender_id:"b",detail:{...award,gross:-1}},{tender_id:"b",detail:award}],1);expect(r.cases[0].award).toBeNull();});
 it("does not fabricate unknown outcomes",()=>{expect(buyerHistory("Gmina","a",[b],[{tender_id:"other",detail:award}],1).cases[0].award).toBeNull();});
 it("keeps verified award and gross exact",()=>{expect(buyerHistory("Gmina","a",[b],[{tender_id:"b",detail:award}],1).cases[0].award).toMatchObject({bidder:"Test",gross:120});});
 it("unverified source never becomes award",()=>{expect(buyerHistory("Gmina","a",[b],[{tender_id:"b",detail:{...award,sourceUrl:"javascript:foo"}}],1).cases[0].award).toBeNull();});
 it("bounded rows, clear partial events, null count if incompatible",()=>{const rows=Array.from({length:31},(_,i)=>({...b,id:String(i)})),events=Array.from({length:101},()=>({tender_id:"1",detail:award}));const r=buyerHistory("Gmina","a",rows,events,2);expect(r.cases.length).toBe(25);expect(r.eventsTruncated).toBe(true);expect(r.total).toBeNull();});
});
it("uses publication time rather than time of late historical import",()=>{
 const r=buyerHistory("Gmina","a",[b],[{tender_id:"b",detail:{...award,publishedAt:"2026-12-20T08:00:00Z",outcome:"cancelled"}},{tender_id:"b",detail:award}],1);
 expect(r.cases[0].award).toMatchObject({outcome:"selected",gross:120});
});
