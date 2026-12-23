import {describe,it,expect} from "vitest";
import {reviewSubcontractScope} from "../lib/tenders/subcontract-scope";
describe("scope review",()=>{
it("uses actual excerpt clauses with evidence but excludes title-only clues",()=>{
const x=reviewSubcontractScope({documents:[{id:"1",title:"SWZ",version:2,source_url:"https://example.com/swz",content_excerpt:"Wykonanie kanalizacji sanitarnej i montaż rozdzielnicy. Przebudowa nawierzchni."},{id:"2",title:"Budowa wentylacji",content_excerpt:"Wartość nieznana"}]});
expect(x.evidence.map(e=>e.trade)).toEqual(["sanitary","electrical","earthwork"]);
expect(x.evidence[0]).toMatchObject({kind:"document",origin:"SWZ · wersja 2",sourceUrl:"https://example.com/swz"});});
it("ignores negative, qualifications and older versions",()=>{
const x=reviewSubcontractScope({documents:[{id:"1",title:"SWZ",version:1,content_excerpt:"Budowa wodociągu."},{id:"2",title:"SWZ",version:2,content_excerpt:"Zakres nie obejmuje wykonania kanalizacji. Wymagane doświadczenie w montażu rozdzielnic. Montaż klimatyzacji."},{id:"3",title:"Pytania do SWZ",content_excerpt:"Budowa kanalizacji?"}]});
expect(x.evidence.map(e=>e.trade)).toEqual(["hvac"]);});
it("takes actual estimate labels, not added assumptions or price",()=>{
const x=reviewSubcontractScope({rows:[{id:"r1",source:"boq",quantity:20,unit:"m",label:"Kabel energetyczny",reference:"E-1"},{id:"r2",source:"added",quantity:10,unit:"m",label:"Wykopy"}]});
expect(x.evidence).toMatchObject([{trade:"electrical",reference:"E-1",quantity:20,unit:"m"}]);});
it("does not classify cable ducts as sanitary",()=>{expect(reviewSubcontractScope({notes:"Wykonanie kanalizacji kablowej."}).evidence.map(e=>e.trade)).toEqual(["telecom"]);});
it("rejects unsafe links and labels notes as not source",()=>{
const x=reviewSubcontractScope({notes:"Montaż światłowodu.",documents:[{id:"1",title:"PT",source_url:"javascript:alert(1)",content_excerpt:"Montaż okien."}]});
expect(x.evidence[0].sourceUrl).toBeUndefined();expect(x.evidence[1].kind).toBe("note");});
});
