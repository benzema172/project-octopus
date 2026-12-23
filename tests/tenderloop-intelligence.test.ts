import {describe,it,expect} from "vitest";
import {tenderDecisionBrief,FORMAL_FIELDS} from "../lib/tenders/decision-brief";
import {compareExcerpts,latestDocumentPairs} from "../lib/tenders/document-diff";
const now=Date.parse("2026-12-23T08:00:00Z");
const base={status:"formal",formal_checklist:{},offer_deadline:"2026-12-29T08:00:00Z",location:"inside" as const,documentCount:1,pendingClarifications:0,questionStatuses:[],estimateRevision:0};
describe("read-only decision brief",()=>{
 it("shows unknown checks rather than invent legal requirements",()=>{const r=tenderDecisionBrief({...base,formal_checklist:{scope:true,qualifications:"true",other:true}},now);expect(r.checked).toBe(1);expect(r.total).toBe(6);expect(r.unchecked).toContain("wadium");expect(r.items.map(i=>i.id)).toEqual(["formal"]);});
 it("prioritizes actual recorded changes and urgent due date",()=>{const r=tenderDecisionBrief({...base,offer_deadline:"2026-12-24T08:00:00Z",pendingClarifications:2},now);expect(r.urgent).toBe(2);expect(r.items.slice(0,2).map(i=>i.id)).toEqual(["deadline","clarifications"]);});
 it("distinguishes no deadline from expired",()=>{expect(tenderDecisionBrief({...base,offer_deadline:null},now).items[0].level).toBe("review");expect(tenderDecisionBrief({...base,offer_deadline:"2026-12-22T08:00:00Z"},now).urgent).toBe(1);});
 it("does not claim approved questions were sent",()=>{const r=tenderDecisionBrief({...base,questionStatuses:["sent","approved"],questions_deadline:"2026-12-22T08:00:00Z"},now);expect(r.items[0].id).toBe("questions");expect(r.items[0].level).toBe("urgent");});
 it("does not raise estimate requirement before Bierz 2",()=>{expect(tenderDecisionBrief(base,now).items.some(i=>i.id==="estimate")).toBe(false);expect(tenderDecisionBrief({...base,status:"detailed"},now).items.some(i=>i.id==="estimate")).toBe(true);});
 it("flags a recorded upcoming visit without inferring mandatory attendance",()=>{const r=tenderDecisionBrief({...base,site_visit_at:"2026-12-24T08:00:00Z"},now);expect(r.items.find(i=>i.id==="visit")?.description).toContain("Sama data nie potwierdza obowiązku");});
 it("does not declare missing docs on official platform",()=>{expect(tenderDecisionBrief({...base,documentCount:0},now).items.find(i=>i.id==="documents")?.description).toContain("może istnieć");});
 it("retains geographic uncertainty",()=>{for(const location of ["unknown","borderline","mixed"] as const)expect(tenderDecisionBrief({...base,location},now).items.find(i=>i.id==="location")?.level).toBe("review");});
 it("does not infer offer readiness even when six recorded",()=>{const r=tenderDecisionBrief({...base,formal_checklist:Object.fromEntries(Object.keys(FORMAL_FIELDS).map(k=>[k,true]))},now);expect(r.checked).toBe(6);expect(r.items).toEqual([]);});
 it("no active risk for submitted, rejected, archived",()=>{for(const status of ["submitted","rejected","archived"])expect(tenderDecisionBrief({...base,status,offer_deadline:null,pendingClarifications:2},now).items).toEqual([]);});
});
describe("bounded exact-version excerpt differences",()=>{
 it("preserves source text and annotates replacements count",()=>{const d=compareExcerpts("Termin 10.01.\nWadium 10 000 zł.","Termin 12.01.\nWadium 10 000 zł.");expect(d.state).toBe("different");expect(d.removed).toBe(1);expect(d.added).toBe(1);expect(d.segments.map(x=>x.text)).toEqual(["Termin 10.01.","Termin 12.01.","Wadium 10 000 zł."]);});
 it("empty is missing, never identical",()=>{expect(compareExcerpts("",null).state).toBe("missing");});
 it("identical saved excerpts are not changes",()=>{expect(compareExcerpts("A. B.","A. B.").state).toBe("same");});
 it("does not silently truncate",()=>{expect(compareExcerpts("A",Array.from({length:241},(_,i)=>String(i)).join("\n")).state).toBe("large");expect(compareExcerpts("A","X".repeat(20001)).state).toBe("large");});
 it("compares only latest consecutive versions of exact title",()=>{const docs=[{id:"a",title:"SWZ",version:2},{id:"b",title:"SWZ",version:1},{id:"c",title:"SWZ",version:3},{id:"x",title:"SWz",version:1},{id:"y",title:"Umowa",version:3},{id:"z",title:"Umowa",version:1}];expect(latestDocumentPairs(docs).map(p=>[p.prior.id,p.current.id])).toEqual([["a","c"]]);});
 it("rejects duplicated versions",()=>{expect(latestDocumentPairs([{id:"a",title:"SWZ",version:2},{id:"b",title:"SWZ",version:1},{id:"c",title:"SWZ",version:1}])).toEqual([]);});
});
