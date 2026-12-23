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
