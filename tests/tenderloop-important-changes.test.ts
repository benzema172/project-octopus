import {describe,it,expect} from "vitest";
import {importantSourceChanges,pendingClarificationCount,documentChangeSignals} from "../lib/tenders/important-changes";
const src=(id:string,old_deadline:string|null,new_deadline:string|null,created_at="2026-12-27T12:00:00Z")=>({id,kind:"source_change",created_at,detail:{title:"Zmiana",old_deadline,new_deadline,source_url:"https://example.test/notice"}});
describe("source change priority without fabricated dates",()=>{
 it("normalizes equivalent offsets and sorts a confirmed latest change first",()=>{
  const rows=importantSourceChanges([src("older","2027-01-05T09:00:00+01:00","2027-01-05T08:00:00Z","2026-12-26T12:00:00Z"),src("new","2027-01-05T08:00:00Z","2027-01-07T08:00:00Z")],"2027-01-07T09:00:00+01:00");
  expect(rows.map(r=>[r.id,r.state,r.latestRecorded,r.card])).toEqual([["new","changed",true,"matches"],["older","same",false,"differs"]]);
 });
 it("never treats date-only, unavailable or invalid values as exact changed dates",()=>{
  const rows=importantSourceChanges([src("a",null,"2027-01-05"),src("b","2027-02-30T08:00:00Z","2027-01-05T08:00:00Z")],"2027-01-05");
  expect(rows.every(r=>r.state==="unknown"&&!r.latestRecorded&&r.card==="unknown")).toBe(true);
  expect(importantSourceChanges([src("x","2027-01-05T08:00:00Z","2027-01-06T08:00:00Z","bad")])[0].latestRecorded).toBe(false);
 });
 it("deduplicates event IDs, keeps distinct events, blocks unsafe link",()=>{
  const a=src("a","2027-01-05T08:00:00Z","2027-01-06T08:00:00Z"),b={...a,id:"b",detail:{...a.detail,source_url:"javascript:alert(1)"}};
  const rows=importantSourceChanges([a,a,b]);expect(rows).toHaveLength(2);expect(rows.find(r=>r.id==="b")?.source).toBeNull();expect(rows.every(r=>!r.latestRecorded)).toBe(true);
 });
 it("authoritative pending set takes precedence; visible history is explicitly limited",()=>{
  const events=[{id:"a",kind:"clarification_logged"},{id:"b",kind:"clarification_logged"},{id:"r",kind:"clarification_resolved",detail:{event_id:"a"}}];
  expect(pendingClarificationCount(events)).toEqual({count:1,authoritative:false});
  expect(pendingClarificationCount(events,[events[0],events[0]])).toEqual({count:1,authoritative:true});
  expect(pendingClarificationCount(events,[])).toEqual({count:0,authoritative:true});
 });
 it("flags only literal differences in consecutive exact title versions, no false change when missing or duplicate",()=>{
  const a={id:"a",title:"Projekt",version:1,content_excerpt:"Płytki"},b={...a,id:"b",version:2,content_excerpt:"Panele"};
  expect(documentChangeSignals([a,b]).get("b")).toEqual({priorVersion:1,currentVersion:2,state:"changed"});
  expect(documentChangeSignals([a,{...b,content_excerpt:null}]).get("b")?.state).toBe("unknown");
  expect(documentChangeSignals([a,{...b,content_excerpt:a.content_excerpt}]).get("b")?.state).toBe("same");
  expect(documentChangeSignals([a,b,{...b,id:"c"}]).size).toBe(0);
  expect(documentChangeSignals([a,{...b,title:"Inny projekt"}]).size).toBe(0);
 });
});
