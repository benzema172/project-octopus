import {describe,it,expect} from "vitest";
import {compareProjectBoq} from "../lib/tenders/project-boq-agent";
const doc=(id:string,title:string,content_excerpt:string,version=1)=>({id,title,content_excerpt,version,source_url:"https://example.test/"+id});
describe("project vs BOQ grounded scope comparison",()=>{
 it("matches same work and separate objects, flags explicit attribute differences and finds unpaired works without changing estimate",()=>{
 const docs=[doc("p","Projekt sanitarny","Montaż rurociągu DN100 PE100.\nMontaż hydrantu naziemnego DN80.\nUłożenie kostki brukowej grubość 8 cm.\nDemontaż zasuwy DN80."),doc("b","Przedmiar robót","1. Montaż rurociągu DN80 PE100 100 m\n2. Montaż hydrantu naziemnego DN80 2 szt.\n3. Montaż zasuwy DN80 3 szt.")];
 const r=compareProjectBoq(docs);
 expect(r.counts.attribute_difference).toBe(1);expect(r.counts.candidate).toBe(1);expect(r.counts.unmatched_project).toBe(2);expect(r.counts.unmatched_boq).toBe(1);
 const pipe=r.rows.find(x=>x.key==="install:pipe")!;expect(pipe.difference).toEqual(["DN: 100 ↔ 80"]);expect(pipe.project[0].quote).toContain("DN100");expect(pipe.boq[0].quote).toContain("DN80");
 for(const e of r.rows.flatMap(x=>[...x.project,...x.boq]))expect(docs.find(d=>d.id===e.documentId)!.content_excerpt.slice(e.offset,e.offset+e.quote.length)).toBe(e.quote);
 });
 it("rejects older versions, bidder questions, alternative or combined actions and multiple objects",()=>{
 const docs=[doc("o","Projekt", "Montaż hydrantu DN50.",1),doc("p","Projekt","Montaż hydrantu DN80.\nMontaż pompy lub hydrantu.\nDostawa i montaż pompy.\nMontaż rurociągu i zasuwy.\nPytanie nr 1:\nMontaż kostki brukowej.",2),doc("b","Przedmiar","Montaż hydrantu DN80 1 szt.")];
 const r=compareProjectBoq(docs);expect(r.rows).toHaveLength(1);expect(r.rows[0].state).toBe("candidate");expect(r.rows[0].project[0].documentId).toBe("p");expect(r.skipped).toBeGreaterThan(0);
 });
 it("withholds missing scope verdict if one source absent and exposes partial",()=>{
 const r=compareProjectBoq([doc("a","Projekt","Montaż hydrantu DN80.")],{total:2,partial:true});
 expect(r.projectDocs).toBe(1);expect(r.boqDocs).toBe(0);expect(r.partial).toBe(true);expect(r.counts.unavailable).toBe(1);expect(r.counts.unmatched_project).toBe(0);
 });
 it("does not automatically distinguish quantities or unresolved many dimensions",()=>{
 const r=compareProjectBoq([doc("p","Projekt","Montaż rurociągu DN80.\nMontaż rurociągu DN100."),doc("b","Przedmiar","Montaż rurociągu DN100 200 m.")]);
 expect(r.rows[0].state).toBe("candidate");expect(r.rows[0].difference).toEqual([]);
 });
});
it("matches typical pipe and chamber lines mentioning an existing excavation without treating them as excavation works",()=>{
 const r=compareProjectBoq([doc("p","Projekt sanitarny","Montaż kanału z rur typu PVC DN200 mm w gotowych wykopach.\nMontaż studni rewizyjnej w gotowym wykopie."),doc("b","Przedmiar","Montaż kanałów z rur typu PVC DN200 mm w gotowych wykopach.\nMontaż studni rewizyjnych w gotowych wykopach.")]);
 expect(r.rows.map(x=>x.key)).toEqual(expect.arrayContaining(["install:pipe","install:chamber"]));expect(r.counts.candidate).toBe(2);
});
