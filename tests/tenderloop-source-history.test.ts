import {expect,test} from "vitest";
import {buildSourceHistory,captureNexusHistory,historyBounds} from "../lib/tenders/source-history";
const H=3600000,iso=(t:number)=>new Date(t).toISOString();
const now=new Date("2026-12-25T18:00:00Z");
function hour(start:number,kind:"ok"|"stale"|"missing"|"error"|"abandoned"|"partial"="ok"){
 const end=start+H,claim=end+9*60000,done=claim+1000;
 return {windowStart:iso(start),windowEnd:iso(end),state:kind==="missing"?"not_captured":kind==="stale"?"partial":kind,claimedAt:kind==="missing"?null:iso(claim),finishedAt:kind==="missing"||kind==="abandoned"?null:iso(done),freshness:kind==="stale"?"stale":kind==="missing"||kind==="error"||kind==="abandoned"?null:"verified",sourceModifiedAt:kind==="stale"?iso(end-90*60000):kind==="ok"||kind==="partial"?iso(end):null};
}
const hours=(start:string,n:number)=>Array.from({length:n},(_,i)=>hour(Date.parse(start)+i*H));
const daily=(day:string,sources:unknown=[{source:"bzp",status:"ok",count:0},{source:"ted",status:"partial",count:200,message:"HTTP 429 secret token"}])=>({run_key:"daily:"+day,status:"partial",finished_at:day+"T19:00:00Z",sources});
test("30/90 days are Warsaw civil dates, no current partial day or fabricated historical success",()=>{
 expect(historyBounds(new Date("2026-12-25T23:10:00Z"),30)).toEqual({from:"2026-11-26",to:"2026-12-25"});
 const r=buildSourceHistory([daily("2026-12-24"),daily("2026-12-25"),{...daily("2026-12-23"),run_key:"regional:2026-12-23"}],null,now,90);
 expect(r.entries).toHaveLength(90);expect(r.entries[0]).toMatchObject({day:"2026-12-24",bzp:{state:"ok",count:0},ted:{state:"partial",cause:"provider",count:200},nexus:null});
 expect(JSON.stringify(r)).not.toContain("secret token");expect(r.entries[1].bzp.state).toBe("missing");expect(r.alerts).toEqual([]);
});
test("actual source report overrides overall partial; duplicate or absent provider status is not a successful source",()=>{
 const r=buildSourceHistory([{...daily("2026-12-24",[{source:"bzp",status:"ok"},{source:"bzp",status:"partial"}]),status:"error",bip:[{sourceId:"a",status:"checked",limited:true},{sourceId:"b",status:"unavailable",limited:false}],bipDeferred:9}],null,now,30);
 expect(r.entries[0]).toMatchObject({bzp:{state:"unknown"},ted:{state:"missing",cause:"unconfirmed"},bip:{checked:1,limited:1,unavailable:1,deferred:9}});
 expect(r.entries[1].bip).toBeNull();
});
test("consecutive warning threshold, missing days break chain, no warnings after only two attempts",()=>{
 const r=buildSourceHistory(["2026-12-24","2026-12-23","2026-12-22"].map(d=>daily(d)),null,now,30);
 expect(r.alerts).toEqual([{source:"ted",count:3,unit:"days"}]);expect(buildSourceHistory([daily("2026-12-24"),daily("2026-12-22")],null,now,30).alerts).toEqual([]);
});
test("aggregate exact hourly CSV observations, not missing pre-activation history; stale/error/abandoned distinct",()=>{
 const list=hours("2026-12-23T23:00:00Z",24);
 list[1]=hour(Date.parse(list[1].windowStart),"stale");list[2]=hour(Date.parse(list[2].windowStart),"missing");list[3]=hour(Date.parse(list[3].windowStart),"error");list[4]=hour(Date.parse(list[4].windowStart),"abandoned");list[5]=hour(Date.parse(list[5].windowStart),"partial");
 const snap=captureNexusHistory({windows:list},now)!;
 expect(snap.days).toEqual([{day:"2026-12-24",hours:24,full:19,partial:1,stale:1,error:1,abandoned:1,cancelled:0,unknown:0,missing:1}]);
 expect(captureNexusHistory({windows:[...list,list[0]]},now)).toBeNull();
 expect(captureNexusHistory({windows:list.slice(1)},now)?.days).toEqual([]);
 const r=buildSourceHistory([{...daily("2026-12-25"),nexus:snap}],null,now,30);
 expect(r.entries[0].nexus).toEqual(snap.days[0]);expect(r.entries[1].nexus).toBeNull();
 expect(buildSourceHistory([{...daily("2026-12-25"),nexus:{...snap,days:[{...snap.days[0],full:24}]}}],null,now,30).entries[0].nexus).toBeNull();
});
test("Warsaw daylight savings: 23 and 25 exact UTC hours",()=>{
 const spring=captureNexusHistory({windows:hours("2026-03-28T23:00:00Z",23)},new Date("2026-03-30T12:00Z"));
 const autumn=captureNexusHistory({windows:hours("2026-10-24T22:00:00Z",25)},new Date("2026-10-26T12:00Z"));
 expect(spring?.days[0]).toMatchObject({day:"2026-03-29",hours:23,full:23});expect(autumn?.days[0]).toMatchObject({day:"2026-10-25",hours:25,full:25});
});
test("hourly warning only after consecutive recorded problems; current completed hours may warn but no full current day",()=>{
 const list=Array.from({length:3},(_,i)=>hour(Date.parse("2026-12-25T14:00:00Z")+i*H,"stale"));
 const h=buildSourceHistory([],{windows:list},now,30);expect(h.alerts).toEqual([{source:"nexus",count:3,unit:"hours"}]);expect(h.entries.every(d=>d.nexus===null)).toBe(true);
 expect(buildSourceHistory([],{windows:list.slice(1)},now,30).alerts).toEqual([]);
 expect(buildSourceHistory([],{windows:[list[0],list[2]]},now,30).alerts).toEqual([]);
});
