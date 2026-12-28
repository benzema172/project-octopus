import {expect,test} from "vitest";
import {rateTimeline,RATE_TIMELINE_LIMIT} from "../lib/tenders/rate-timeline";
const row={id:"D075",label:"Kostka brukowa 8 cm",unit:"m2",quantity:20,pricing_state:"confirmed",price_reference:"Archiwalny kosztorys",material:100,labor_hours:1,equipment:10,transport:5,disposal:2,other:3};
const rev=(revision:number,rows:unknown[]= [row],labor_rate=30)=>({revision,rows,labor_rate,created_at:"2026-12-01T10:00:00Z"});
const now=new Date("2026-12-28T12:00:00Z");
test("latest new saved rate is listed immediately with older immutable exact same row and delta",()=>{
 const a=rateTimeline([rev(2,[{...row,material:120,price_reference:"Nowa kalkulacja"}]),rev(1)],"D075",row.label,"m²",2,now);
 expect(a.entries.map(x=>[x.revision,x.direct,x.deltaFromPrevious])).toEqual([[2,170,20],[1,150,null]]);
 expect(a.entries[0].source).toBe("Nowa kalkulacja");expect(a.partial).toBe(false);
});
test("rejects pending, changed description/size, duplicate ID and duplicate rev; old exact evidence remains",()=>{
 const r=rateTimeline([rev(6,[{...row,pricing_state:"pending"}]),rev(5,[{...row,label:"Kostka brukowa 6 cm"}]),rev(4,[row,row]),rev(3),rev(3),rev(2),rev(1)],"D075",row.label,"m2",7,now);
 expect(r.entries.map(x=>x.revision)).toEqual([2,1]);expect(r.ignored).toBe(5);expect(r.partial).toBe(true);
});
test("bounded and no fictitious rates",()=>{
 const r=rateTimeline(Array.from({length:RATE_TIMELINE_LIMIT+2},(_,i)=>rev(i+1)),row.id,row.label,row.unit,RATE_TIMELINE_LIMIT+2,now);
 expect(r.entries).toHaveLength(RATE_TIMELINE_LIMIT);expect(r.partial).toBe(true);
 expect(rateTimeline([],row.id,row.label,row.unit,0,now)).toMatchObject({entries:[],partial:false});
});
