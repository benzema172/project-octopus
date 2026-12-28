import {describe,it,expect} from "vitest";
import {mapClarificationImpact,appendImpactLinks,formatImpactLink} from "../lib/tenders/clarification-impact";
const row=(id:string,label:string,reference:string)=>({id,label,reference,applies_to:["boq","full"]});
describe("clarification position impact",()=>{
 it("maps explicit position only, not question number, dates, DN or quantities",()=>{
  const result=mapClarificationImpact("Pytanie 17. Dla poz. 3.2 należy zmienić wymiar z 500 na 300. 22.12.2026",[
   row("a","Montaż rurociągu","PR poz. 3.2"),row("b","Inna rura","poz. 3"),row("c","Studnia","poz. 17"),row("d","Inne","poz. 500")]);
  expect(result.candidates.map(c=>[c.id,c.kind,c.evidence])).toEqual([["a","position","poz. 3.2"]]);
 });
 it("marks repeats across branches ambiguous and does not infer a price change",()=>{
  const result=mapClarificationImpact("Korekta dotyczy pozycji nr 7.",[row("a","Wykopy","Sanitarna poz. 7"),row("b","Zbrojenie","Konstrukcyjna poz. 7")]);
  expect(result.candidates.map(v=>v.kind)).toEqual(["ambiguous_position","ambiguous_position"]);
 });
 it("matches complete label phrases only; no generic partial guess and no artificial source",()=>{
  const result=mapClarificationImpact("Wykonanie izolacji przeciwwodnej fundamentów jest wymagane.",[row("a","Izolacji przeciwwodnej fundamentów","rys. 5"),row("b","Izolacja",""),row("c","Przeciwwodnej fundamentów podziemi","")]);
  expect(result.candidates.map(c=>c.id)).toEqual(["a"]);expect(result.candidates[0].kind).toBe("phrase");
 });
 it("bounds results and never invents missing rows",()=>{
  const result=mapClarificationImpact("poz. 1",Array.from({length:2100},(_,i)=>row(String(i),"Test","poz. 1")));
  expect(result.scannedCount).toBe(2000);expect(result.candidates.length).toBe(30);expect(result.truncated).toBe(true);
  expect(mapClarificationImpact("poz. 1",[null,{},row("a","Test","rys. 1")]).candidates).toEqual([]);
 });
 it("appends only checked links and leaves decision unchanged with none",()=>{
  const candidate=mapClarificationImpact("poz. 2",[row("a","Kostka","poz. 2")]).candidates[0];
  const link=formatImpactLink(candidate,4);
  expect(appendImpactLinks("Sprawdzono",[link,link])).toContain("Rew. 4 · Kostka · poz. 2 · ID a");
  expect(appendImpactLinks("Sprawdzono",[])).toBe("Sprawdzono");
  expect(appendImpactLinks("x".repeat(3000),[link])).toBeNull();
 });
});

describe("source-bound correction review",()=>{
 const pipe={...row("pipe","Kanał PVC DN200","Kosztorys Łekno, 5"),quantity:327.8,unit:"m",note:"Przedmiar | PR sanitarne poz. 5"};
 const connection={...row("connection","Przyłącza PVC DN160","Kosztorys Łekno, 6"),quantity:69.1,unit:"m",note:"Przedmiar | PR sanitarne poz. 6"};
 const q6="PYTANIE NR 6\nW przedmiarze robót sanitarnych wskazano:\npoz. 5 – kanalizacja DN200: 327,80 m,\npoz. 6 – przyłącza DN160: 69,10 m.\nODPOWIEDŹ NA PYTANIE NR 6\nZgodnie z PT (str.14 pkt.8) należy wykonać:\n- kanał Ø 200 mm – 303,8m,\n- przyłącza wodociągowe – 93,2m.";
 it("recovers explicit historical PR references, compares matching diameter and avoids conflating water connections",()=>{
  const road={...row("road","Koryto","PR drogowe poz. 5"),quantity:327.8,unit:"m"};
  const result=mapClarificationImpact(q6,[pipe,connection,road]);
  expect(result.candidates.map(c=>c.id)).toEqual(["pipe","connection"]);
  expect(result.candidates[0].review).toMatchObject({kind:"quantity",current:327.8,proposed:303.8,unit:"m"});
  expect(result.candidates[1].review).toBeUndefined();
  expect(result.checks.some(c=>c.label==="Ilości i jednostki")).toBe(true);
  expect(pipe.quantity).toBe(327.8);
 });
 it("shows agreement, rejects mismatched unit and ambiguities",()=>{
  expect(mapClarificationImpact(q6,[{...pipe,quantity:303.8}]).candidates[0].review?.kind).toBe("already");
  expect(mapClarificationImpact(q6,[{...pipe,unit:"m2"}]).candidates[0].review).toBeUndefined();
  expect(mapClarificationImpact(q6,[pipe,{...pipe,id:"duplicate"}]).candidates.every(c=>!c.review)).toBe(true);
 });
 it("separates questions from answers and identifies additional cost groups even without candidates",()=>{
  const r=mapClarificationImpact("PYTANIE NR 11\nCzy pompy?\nODPOWIEDŹ NA PYTANIE NR 11\nNależy przewidzieć ewentualną konieczność odwodnienia wykopów.\nPYTANIE NR 12\nCzy użyć gruntu rodzimego?\nODPOWIEDŹ NA PYTANIE NR 12\nNależy przewidzieć zasypanie wykopów gruntem zagęszczanym z dowozu w ilościach wskazanych w przedmiarze.\nPYTANIE NR 13\nCzy można zmienić?\nODPOWIEDŹ NA PYTANIE NR 13\nNależy przewidzieć zastosowanie wykopów wąskoprzestrzennych z obudową systemową.",[]);
  expect(r.candidates).toEqual([]);
  expect(r.checks.map(c=>c.label)).toEqual(["Odwodnienie i sprzęt","Bilans gruntu, transport i zagospodarowanie","Technologia i zabezpieczenie wykopu"]);
  expect(mapClarificationImpact("PYTANIE NR 1\nCzy należy zastosować pompę?",[]).checks).toEqual([]);
 });
 it("compares explicit before/after with exact position, guards old revision and conditional corrections",()=>{
  const r={...row("r","Kostka","poz. 4"),quantity:20,unit:"m²"};
  const e="Dla poz. 4 należy zmienić ilość z 20 m² na 15 m².";
  expect(mapClarificationImpact(e,[r]).candidates[0].review).toMatchObject({kind:"quantity",current:20,proposed:15});
  expect(mapClarificationImpact(e,[{...r,quantity:16}]).candidates[0].review?.kind).toBe("check");
  expect(mapClarificationImpact("Nie należy zmieniać poz. 4 z 20 m² na 15 m².",[r]).candidates[0].review).toBeUndefined();
 });
 it("does not interpret a different quantity, technical thickness, or uncertain statement as correction",()=>{
  expect(mapClarificationImpact(q6.replace("303,8m","około 303,8m"),[pipe]).candidates[0].review).toBeUndefined();
  expect(mapClarificationImpact(q6.replace("303,8m","303,8 mm"),[pipe]).candidates[0].review).toBeUndefined();
  expect(mapClarificationImpact(q6.replace("303,8m","303,8m lub 260m"),[pipe]).candidates[0].review).toBeUndefined();
 });
});
