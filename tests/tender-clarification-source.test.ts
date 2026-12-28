import {describe,it,expect} from "vitest";
import {parseClarificationSource,parseNumberedAnswer,planClarificationSource} from "../lib/tenders/clarification-source";
const sourceUrl="https://platformazakupowa.pl/file/get_new/"+"a".repeat(32)+".pdf",procedureUrl="https://ezamowienia.gov.pl/mp-client/search/list/ocds-148610-11111111-2222-3333-4444-555555555555",sourceProcedureUrl="https://platformazakupowa.pl/transakcja/123456";
const externalId="2026/BZP 00000001/01",identity={external_id:externalId,procedure_url:procedureUrl};
const answer=(n:number)=>({number:n,excerpt:`PYTANIE NR ${n}\nCzy wykonać dany element?\n\nODPOWIEDŹ NA PYTANIE NR ${n}\nNależy wykonać robociznę.`,impact:"Sprawdzić pozycje i koszty, bez zmiany."});
const base={format:"tenderloop-clarification-source-v1",reference:"TEST",externalId,procedureUrl,sourceProcedureUrl,sourceFile:"Odpowiedzi.pdf",sourceUrl,sourceSha256:"b".repeat(64),sourceDate:"2026-12-21",items:[answer(2),answer(6)]};
describe("source clarification packet",()=>{
 it("validates case identity, source and specific paired question number while preserving transcript",()=>{
  const parsed=parseClarificationSource(base,identity)!;expect(parsed.items).toEqual(base.items);
  expect(parseNumberedAnswer(base.items[0].excerpt)?.number).toBe(2);
  expect(parseClarificationSource({...base,procedureUrl:procedureUrl.replace("555555555555","333333333333")},identity)).toBeNull();
  expect(parseClarificationSource({...base,externalId:"2026/BZP 00000002/01"},identity)).toBeNull();
  expect(parseClarificationSource({...base,sourceUrl:"https://example.test/answer.pdf"},identity)).toBeNull();
  expect(parseClarificationSource({...base,sourceDate:"2026-02-31"},identity)).toBeNull();
  expect(parseClarificationSource({...base,items:[answer(6),answer(6)]},identity)).toBeNull();
  expect(parseClarificationSource({...base,items:[{...answer(6),excerpt:answer(2).excerpt}]},identity)).toBeNull();
  expect(parseClarificationSource({...base,items:[{...answer(6),excerpt:answer(6).excerpt+"\nPYTANIE NR 7\nTreść"}]},identity)).toBeNull();
 });
 it("recognizes exact old transcript on procedure URL; conflicting same question cannot be replaced",()=>{
  const p=parseClarificationSource(base,identity)!;
  const old=answer(6).excerpt.replace("Czy wykonać dany element?","Czy wykonać\n dany element?");
  expect(planClarificationSource(p,[{id:"old",detail:{source_url:sourceProcedureUrl,excerpt:old}}])).toEqual([{number:2,state:"new",existingIds:[]},{number:6,state:"existing",existingIds:["old"]}]);
  expect(planClarificationSource(p,[{id:"old-flat",detail:{source_url:sourceProcedureUrl,title:"Wyjaśnienie — odpowiedź nr 6",excerpt:old.replace(/\s+/g," ")}}])[1].state).toBe("existing");
  expect(planClarificationSource(p,[{id:"old",detail:{source_url:sourceProcedureUrl,excerpt:old.replace("Należy wykonać","Nie należy wykonać")}}])[1].state).toBe("conflict");
  expect(planClarificationSource(p,[{id:"other",detail:{source_url:"https://platformazakupowa.pl/transakcja/654321",excerpt:old}}])[1].state).toBe("new");
  expect(planClarificationSource(p,[{id:"a",detail:{source_url:sourceUrl,excerpt:old}},{id:"b",detail:{source_url:sourceProcedureUrl,excerpt:old}}])[1].state).toBe("conflict");
 });
});
