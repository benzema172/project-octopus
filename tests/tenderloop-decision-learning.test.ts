import {expect,test} from "vitest";
import {learningExamples,rankFromDecisions,DECISION_HISTORY_LIMIT,AWARD_HISTORY_LIMIT,type DecisionRecord,type LearningCase,type LearningExample} from "../lib/tenders/decision-learning";
import type {ResultWatchEvent} from "../lib/tenders/result-watch";
const now=new Date("2026-12-25T07:00:00Z");
const c=(id:string,status:string,title="Modernizacja kanalizacji sanitarnej przepompowni"):LearningCase=>({id,title,status,reference:null,offer_deadline:"2026-12-20T08:00:00Z",source_url:"https://example.org/tender",procedure_url:null,source_revision_published_at:null});
const d=(tender_id:string,from_status:string,to_status:string,created_at="2026-12-21T08:00:00Z",id=tender_id):DecisionRecord=>({id,tender_id,from_status,to_status,created_at});
const a=(tender_id:string,detail:Record<string,unknown>={},id=tender_id):ResultWatchEvent=>({id,tender_id,kind:"market_award_logged",created_at:"2026-12-23T09:00:00Z",detail:{sourceUrl:"https://example.org/result",publishedAt:"2026-12-22T09:00:00Z",outcome:"selected",bidder:"Inna firma",gross:1000,...detail}});
test("only explicit latest valid decisions corroborated by current stage, no archive or status-only inference",()=>{
 const cases=[c("1","formal"),c("2","rejected"),c("3","observed"),c("4","formal"),c("5","rejected"),c("6","formal"),c("7","formal")];
 const events=[d("1","new","formal"),d("2","new","rejected"),d("3","formal","observed"),d("4","new","formal","2026-12-20T08:00:00Z"),d("4","formal","rejected","2026-12-21T08:00:00Z"),d("6","new","formal"),d("6","new","rejected","2026-12-21T08:00:00Z","other"),d("7","formal","formal"),d("foreign","new","formal")];
 const h=learningExamples(cases,events,[],now);
 expect(h.examples.map(x=>[x.id,x.kind])).toEqual([["1","accepted"],["2","rejected"]]);expect(h.totals).toEqual({accepted:1,rejected:1,award:0});
});
test("market examples only verified recorded selections after deadline and source revision; no cancelled, conflicts, future, or partial",()=>{
 const cases=[c("win","archived"),c("cancel","formal"),c("conflict","observed"),c("future","formal"),{...c("stale","formal"),source_revision_published_at:"2026-12-23T10:00:00Z"},c("early","formal")];
 const events=[a("win"),a("cancel",{outcome:"cancelled",note:"brak finansowania"}),a("conflict"),a("conflict",{bidder:"Ktoś inny"},"second"),a("future",{publishedAt:"2027-01-01T10:00:00Z"}),a("stale"),a("early",{publishedAt:"2026-12-19T08:00:00Z"})];
 expect(learningExamples(cases,[],events,now).examples).toMatchObject([{id:"win",kind:"award",sourceUrl:"https://example.org/result"}]);
 expect(learningExamples(cases,[],Array(AWARD_HISTORY_LIMIT+1).fill(a("win")),now)).toMatchObject({awardTruncated:true,examples:[]});
 expect(learningExamples([c("1","formal")],Array(DECISION_HISTORY_LIMIT+1).fill(d("1","new","formal")),[],now)).toMatchObject({decisionTruncated:true,examples:[]});
});
test("positive and negative samples cause opposite priorities; awards optional, unknown neutral and self excluded",()=>{
 const ex=(id:string,kind:LearningExample["kind"],title:string):LearningExample=>({key:kind+":"+id,id,kind,title,stage:"formal",at:now.toISOString()});
 const examples=[ex("yes","accepted","Modernizacja kanalizacji sanitarnej przepompowni"),ex("no","rejected","Dostawa komputerów i drukarek"),ex("yes","award","Modernizacja kanalizacji sanitarnej przepompowni"),ex("market","award","Budowa świetlicy wiejskiej")];
 const results=rankFromDecisions([{id:"p",title:"Przebudowa kanalizacji sanitarnej przepompowni"},{id:"n",title:"Zakup komputerów i drukarek"},{id:"u",title:"Nasadzenia drzew"},{id:"w",title:"Remont świetlicy wiejskiej"},{id:"yes",title:examples[0].title}],examples);
 expect(results[0]).toMatchObject({id:"p",score:75,award:null});
 expect(results.find(x=>x.id==="n")?.score).toBeLessThan(0);
 expect(results.find(x=>x.id==="u")).toMatchObject({score:0,matched:false});
 expect(results.find(x=>x.id==="yes")).toMatchObject({score:0,matched:false});
 expect(results.find(x=>x.id==="w")?.score).toBeGreaterThan(0);
 expect(rankFromDecisions([{id:"p",title:examples[0].title}],[])[0].score).toBe(0);
});
