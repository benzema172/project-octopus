import {describe,it,expect} from "vitest";
import {emptyDraftHistory,estimateDraftHistoryReducer as reduce,ESTIMATE_UNDO_LIMIT,estimateHistoryShortcut,type EstimateDraftHistory} from "../lib/tenders/estimate-draft-history";
import type {EstimateInput} from "../lib/tenders/estimates";
const base:EstimateInput={rows:[],labor_rate:30,overhead:0,profit:0,revision:2};
describe("bounded draft history",()=>{
 it("a bulk action is one step, undo restores exact saved reference and redo restores exact result",()=>{
  const ready=reduce(emptyDraftHistory,{type:"reset",draft:base}),next={...base,labor_rate:31};
  const edited=reduce(ready,{type:"edit",next});expect(edited.past).toEqual([base]);
  const undone=reduce(edited,{type:"undo"});expect(undone.draft).toBe(base);expect(undone.future).toEqual([next]);
  expect(reduce(undone,{type:"redo"}).draft).toBe(next);
  expect(reduce(undone,{type:"edit",next:{...base,labor_rate:32}}).future).toHaveLength(0);
 });
 it("no-op CAS edits are not recorded, reset clears saved/reloaded history",()=>{
  const ready=reduce(emptyDraftHistory,{type:"reset",draft:base});
  expect(reduce(ready,{type:"edit",next:current=>current})).toBe(ready);
  expect(reduce(ready,{type:"edit",next:{...base}})).toBe(ready);
  const edited=reduce(ready,{type:"edit",next:{...base,profit:10}}),saved={...edited.draft!,revision:3};
  const reset=reduce(edited,{type:"reset",draft:saved});expect(reset.past).toEqual([]);expect(reset.future).toEqual([]);expect(reduce(reset,{type:"undo"}).draft).toBe(saved);
 });
 it("bounded snapshots cannot cross read/save boundaries",()=>{
  let h:EstimateDraftHistory=reduce(emptyDraftHistory,{type:"reset",draft:base});
  for(let n=1;n<=ESTIMATE_UNDO_LIMIT+5;n++)h=reduce(h,{type:"edit",next:{...base,profit:n}});
  expect(h.past).toHaveLength(ESTIMATE_UNDO_LIMIT);
  for(let n=0;n<ESTIMATE_UNDO_LIMIT;n++)h=reduce(h,{type:"undo"});
  expect(h.draft?.profit).toBe(5);expect(h.future).toHaveLength(ESTIMATE_UNDO_LIMIT);
  expect(reduce(h,{type:"undo"})).toBe(h);
 });
 it("scoped keyboard shortcuts never intercept editing, composition, or repeated keys",()=>{
  const key={key:"z",ctrlKey:true,metaKey:false,altKey:false,shiftKey:false,repeat:false,isComposing:false,defaultPrevented:false,editable:false};
  expect(estimateHistoryShortcut(key)).toBe("undo");expect(estimateHistoryShortcut({...key,shiftKey:true})).toBe("redo");
  expect(estimateHistoryShortcut({...key,key:"y"})).toBe("redo");expect(estimateHistoryShortcut({...key,ctrlKey:false,metaKey:true})).toBe("undo");
  for(const x of [{editable:true},{altKey:true},{isComposing:true},{repeat:true},{defaultPrevented:true},{ctrlKey:false}])expect(estimateHistoryShortcut({...key,...x})).toBeNull();
 });
});
