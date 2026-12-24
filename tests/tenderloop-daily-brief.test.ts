import {describe,it,expect} from "vitest";
import {rankDailyHighlights,latestDailyRun,scanBrief,industryHints,HIGHLIGHT_LIMIT,type DailyHighlight} from "../lib/tenders/daily-brief";
const base:DailyHighlight={id:"1",kind:"new",title:"Budowa kanalizacji",location:"inside",source:"bzp",sourceUrl:"https://ezamowienia.gov.pl/test",workLocation:"Wągrowiec",deadline:"2027-01-05T08:00:00Z",industries:["Sanitarna"]};
describe("Evening brief",()=>{
 it("selects daily rather than the most recent manual or regional scan; identifies in-progress daily without summary",()=>{
  const yesterday={created_at:"2026-12-22T19:00:00Z",summary:{mode:"daily"}},manual={created_at:"2026-12-23T09:00:00Z",summary:{mode:"manual"}},today={run_key:"daily:2026-12-23",created_at:"2026-12-23T19:00:00Z",status:"running"};
  expect(latestDailyRun([manual,yesterday,today])).toEqual(today);
  expect(scanBrief(today)).toMatchObject({mode:"daily",day:"2026-12-23",statusLabel:"W toku",created:null,highlights:{total:null,items:[]}});
 });
 it("does not turn a missing or invalid count into zero",()=>{
  expect(scanBrief({summary:{created:0,updated:"0",confirmedInside:-1,unknown:1.5,deferredReview:{queued:0}}})).toMatchObject({created:0,updated:null,inside:null,unknown:null,queue:0});
 });
 it("keeps exact IDs only, merges a new notice and its amendment and prioritizes changes",()=>{
  const altered={...base,kind:"change" as const,location:null,workLocation:null,deadline:"2027-01-06T08:00:00Z",sourceUrl:"https://ezamowienia.gov.pl/change"};
  const result=rankDailyHighlights([base,{...base,id:"2"},altered,{...altered,id:"3",previousDeadline:base.deadline}]);
  expect(result.total).toBe(3);expect(result.items[0].id).toBe("3");
  expect(result.items.find(x=>x.id==="1")).toMatchObject({kind:"new",location:"inside",deadline:altered.deadline,sourceUrl:base.sourceUrl,changeSourceUrl:altered.sourceUrl});
 });
 it("bounds highlights and ranks verified local before unknown",()=>{
  const result=rankDailyHighlights([{...base,id:"unknown",location:"unknown"},...Array.from({length:20},(_,i)=>({...base,id:String(i)}))]);
  expect(result.total).toBe(21);expect(result.items).toHaveLength(HIGHLIGHT_LIMIT);expect(result.items.every(x=>x.location==="inside")).toBe(true);
 });
 it("does not claim unsafe links or unknown status; keeps independent CSV coverage",()=>{
  const report=scanBrief({status:"partial",summary:{mode:"daily",scanProfile:{area:"Wągrowiec",radius:60,sources:["bzp","ted","unknown"]},sources:[{source:"bzp",status:"partial",count:55},{source:"ted",status:"error"}],openNexusDaily:{state:"duplicate",status:"ok"},highlights:{total:2,items:[base,{...base,id:"unsafe",sourceUrl:"javascript:alert(1)"}]}}});
  expect(report).toMatchObject({statusLabel:"Częściowy",scope:{area:"Wągrowiec",radius:60,sources:["bzp","ted"]},csv:{state:"duplicate",status:"ok",accepted:null},highlights:{total:2,items:[{...base,deadline:"2027-01-05T08:00:00.000Z"}]}});
  expect(report.sources[1].count).toBeNull();
 });
 it("keeps last change's deadline and original previous deadline",()=>{
  const a={...base,kind:"change" as const,previousDeadline:"2027-01-03T08:00:00Z"},b={...a,deadline:"2027-01-09T08:00:00Z",previousDeadline:a.deadline};
  expect(rankDailyHighlights([a,b]).items[0]).toMatchObject({deadline:b.deadline,previousDeadline:a.previousDeadline});
 });
 it("labels recognized industry as hint and unknown titles without invention",()=>{
  expect(industryHints("Budowa sieci kanalizacji sanitarnej")).toContain("Sanitarna");
  expect(industryHints("Dostawa energii elektrycznej")).toEqual([]);
 });
});
it("uses safe diagnostic labels instead of leaked raw provider errors; duplicate source rows are unconfirmed",()=>{
 const report=scanBrief({summary:{sources:[{source:"bzp",status:"error",count:0,message:"HTTP 429 https://example.test?token=SECRET"},{source:"ted",status:"ok",count:10},{source:"ted",status:"partial",count:9}]}});
 expect(report.sources[0].message).toContain("HTTP 429");expect(JSON.stringify(report.sources)).not.toContain("SECRET");expect(report.sources[1]).toMatchObject({status:"unknown",count:null});
});
it("normalizes equivalent deadline instants so the UI does not report a false changed deadline",()=>{
 const report=scanBrief({summary:{revisionConflicts:2,highlights:{total:1,items:[{...base,kind:"change",deadline:"2026-12-29T09:00:00Z",previousDeadline:"2026-12-29T10:00:00+01:00"}]}}});
 expect(report.revisionConflicts).toBe(2);expect(report.highlights.items[0].deadline).toBe(report.highlights.items[0].previousDeadline);
});
