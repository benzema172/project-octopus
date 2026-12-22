import {describe,it,expect} from "vitest";
import {historicalRates,RATE_HISTORY_LIMIT,RATE_RESULT_LIMIT} from "../lib/tenders/rate-history";
const dated="2026-12-22T09:00:00Z";
const row={id:"R1",label:"Rura PE 110 PN16",unit:"m",quantity:20,pricing_state:"confirmed",price_reference:"Oferta dostawcy 20.12.2026",material:100,labor_hours:1,equipment:20,transport:5,disposal:2,other:0};
const revision=(id:string,rows:unknown[],rev=2)=>({tender_id:id,revision:rev,created_at:dated,snapshot:{rows,labor_rate:29}});
describe("TenderLoop rate history",()=>{
 it("selects only exact label and unit with explicitly confirmed source, no quantities copied",()=>{
   const all=[revision("other",[row,{...row,id:"R2",label:"Rura PE 110 PN10"},{...row,id:"R3",unit:"szt"},{...row,id:"R4",pricing_state:"pending"},{...row,id:"R5",price_reference:""},{...row,id:"R6",material:-1},{...row,id:"R7",quantity:0},{...row,id:"R8",pricing_state:undefined}])];
   const rates=historicalRates(all," RURA PE 110 PN16 ","M","current");
   expect(rates).toHaveLength(1);
   expect(rates[0]).toMatchObject({tenderId:"other",rowId:"R1",revision:2,savedAt:dated,previousLaborRate:29,material:100,labor_hours:1,source:"Oferta dostawcy 20.12.2026"});
   expect(rates[0]).not.toHaveProperty("quantity");
   expect(historicalRates(all,"Rura PE 110","m","current")).toEqual([]);
 });
 it("does not revive an older price after latest revision revoked certification",()=>{
   const list=[revision("other",[{...row,pricing_state:"pending"}],2),revision("other",[row],1),revision("current",[row])];
   expect(historicalRates(list,row.label,row.unit,"current")).toEqual([]);
 });
 it("limits scanned revisions and results; excludes duplicate IDs",()=>{
   const many=Array.from({length:RATE_HISTORY_LIMIT+10},(_,i)=>revision("t"+i,[row]));
   expect(historicalRates(many,row.label,row.unit,"current")).toHaveLength(RATE_RESULT_LIMIT);
   expect(historicalRates([revision("t",[row,{...row}])],row.label,row.unit,"current")).toEqual([]);
   expect(historicalRates([...Array.from({length:RATE_HISTORY_LIMIT},(_,i)=>revision("x"+i,[])),revision("late",[row])],row.label,row.unit,"current")).toEqual([]);
 });
});
