import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {tenderFit} from "../lib/tenders/fit-score";
import {tenderPreference} from "../lib/tenders/preference-agent";
import {recognizeTenderScope} from "../lib/tenders/scope-agent";
const base={title:"Roboty – zadanie 3",industries:["sanitary"],keywords:["hydrantów"],location:{bucket:"inside" as const,label:"ok. 5 km"},locationVerified:true,radiusKm:60,areaLabel:"Wągrowiec",source:"bzp",sourceRevisionPublishedAt:null,sourceUrl:"https://example.test/notice",originalCpvCodes:["45231300-8"]};
const doc=(id:string,title:string,text:string,source="https://example.test/"+id)=>({id,title,version:1,source_url:source,content_excerpt:text});
describe("source-evidenced preference agent",()=>{
 it("uses verified original CPV and source-linked scope without awarding formal eligibility points",()=>{
  const text="Montaż hydrantów naziemnych DN80, zgodnie z projektem.";
  const scope=recognizeTenderScope([doc("d","Projekt sanitarny",text)],1),f=tenderFit({...base,scope,scopeState:"ready"});
  expect(f).toMatchObject({lower:40,upper:100,coverage:40,score:null,preference:{priority:"supported",geography:"inside",radiusKm:60,scopeKeywords:true,cpv:{status:"verified",codes:["45231300"]}}});
  expect(f.preference.signals[0]).toMatchObject({industry:"sanitary",cpv:true,works:1,sourceEvidence:[{documentId:"d",quote:text}]});
 });
 it("does not derive CPV from a stale revision, coarse code, buyer, or title-only guess",()=>{
  const stale=tenderPreference({...base,originalCpvCodes:["45310000"],sourceRevisionPublishedAt:"2026-12-27T09:00:00Z"});
  expect(stale.cpv.status).toBe("unverified");expect(stale.priority).toBe("no_signal");
  const broad=tenderPreference({...base,originalCpvCodes:["45000000"]});expect(broad.cpv.status).toBe("coarse");expect(broad.signals).toEqual([]);
  const title=tenderPreference({...base,title:"Budowa kanalizacji sanitarnej",sourceUrl:null,locationVerified:false});
  expect(title).toMatchObject({priority:"review",geography:"unknown",cpv:{status:"unverified"}});
 });
 it("does not infer small roads from major road CPV or absent radius proof",()=>{
  const a=tenderPreference({...base,title:"Budowa obwodnicy miasta",industries:["small_road"],originalCpvCodes:["45233100"]});
  expect(a.priority).toBe("no_signal");expect(a.signals).toEqual([]);
  const scope=recognizeTenderScope([doc("d","Projekt sanitarny","Montaż hydrantów naziemnych DN80.")],1);
  expect(tenderPreference({...base,scope,location:{bucket:"outside",label:"80 km"}}).priority).toBe("outside");
  expect(tenderPreference({...base,scope,location:{bucket:"mixed",label:"Część poza zasięgiem"}}).priority).toBe("review");
 });
 it("uses partial, clarification and exclusion/context as review rather than automatic disqualification",()=>{
  const scope=recognizeTenderScope([doc("d","Projekt sanitarny","Montaż hydrantów naziemnych DN80."),doc("e","Wyjaśnienia SWZ","Nie przewiduje się montażu hydrantów naziemnych.")],2);
  const a=tenderPreference({...base,scope});expect(a.priority).toBe("review");expect(a.contextSignals).toContain("Sanitarna");
  const missing=recognizeTenderScope([doc("d","Projekt sanitarny","Montaż hydrantów naziemnych DN80.")],2);expect(tenderPreference({...base,scope:missing}).priority).toBe("review");
  const current=recognizeTenderScope([doc("d","Projekt sanitarny","Montaż hydrantów naziemnych DN80.")],1);
  expect(tenderPreference({...base,scope:current,reviewStale:true}).priority).toBe("review");
 });
 it("blocks request headings as source-positive works and keeps unlinked evidence only as unverified",()=>{
  const text="Pytanie nr 1:\nMontaż hydrantów naziemnych DN80.\nOdpowiedź: Nie przewiduje się montażu hydrantów.";
  const scope=recognizeTenderScope([doc("q","Wyjaśnienia SWZ",text)],1);
  expect(scope.evidence.every(e=>e.kind!=="works"&&e.kind!=="boq")).toBe(true);
  const contextOnly=tenderPreference({...base,originalCpvCodes:undefined,scope});expect(contextOnly.matchedLabels).toEqual([]);expect(contextOnly.priority).toBe("no_signal");
  const unlinked=recognizeTenderScope([doc("e","Projekt sanitarny","Montaż hydrantów DN80.","")],1);
  expect(tenderPreference({...base,scope:unlinked}).priority).toBe("review");
 });
});

it("reuses scope evidence from the existing authorized read and uses one compact card clue",()=>{
 const loop=readFileSync("components/company/TenderLoop.tsx","utf8"),facts=readFileSync("components/company/TenderDocumentFacts.tsx","utf8");
 expect(loop).toContain("onScopeEvidence={setScopeObservation}");expect(loop).toContain("scopeObservation?.documentKey===documentKey");expect(loop).toContain("<TenderPreferenceHint tender={tender} profile={profile}/>");expect(facts).toContain("onScopeEvidence?.({documentKey,state:scope?");
 for(const k of ["date","amount","scope","worksite"])expect(facts).toContain('key={key+":'+k+'"}');
});
