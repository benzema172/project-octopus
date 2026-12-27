import {describe,it,expect} from "vitest";
import {alternativeBasis,blankAlternative,compareAlternatives,ALTERNATIVE_COSTS,type AltDraft,type AltDoc,type AltOption} from "../lib/tenders/technical-alternatives";
import {projectDocumentKey} from "../lib/tenders/reviewed-project-links";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const row=(n:number,patch:Partial<EstimateRow>={}):EstimateRow=>({id:id(n),label:"Robota "+n,reference:"PZT "+n,document_revision:"R2",unit:"m²",quantity:20,source:"boq",applies_to:["boq","design","full"],material:12,labor_hours:1,equipment:1,transport:1,disposal:1,other:1,pricing_state:"confirmed",...patch});
const input:EstimateInput={revision:7,overhead:20,profit:25,labor_rate:29,rows:[row(1),row(2,{unit:"m³",quantity:5}),row(3,{pricing_state:"pending"}),row(4,{document_revision:null})]};
const docs:AltDoc[]=[{id:id(101),title:"Projekt.pdf",version:1,created_at:"2026-12-01T10:00:00Z",content_excerpt:"Wersja stara. Dopuszcza wyłącznie X."},{id:id(102),title:"Projekt.pdf",version:2,created_at:"2026-12-02T10:00:00Z",content_excerpt:"[Wyciąg z lokalnego pliku; SHA-256: "+"a".repeat(64)+"; strony]\n[Strona 4]\nDopuszcza się wariant A i B pod warunkiem zgodności z wymaganiem testowym."},{id:id(103),title:"Przedmiar.pdf",version:1,created_at:"2026-12-02T10:00:00Z",content_excerpt:"Pozycja 1."}];
const key=projectDocumentKey(docs)!;
const basis=alternativeBasis(input,key,7,0,true,docs);if(!basis.ok)throw Error(basis.error);
const option=(name:string,amount:string,hours:string,days:string):AltOption=>({...blankAlternative(),name,parameters:"Zgodność z wymaganiami testowymi dla obydwu pozycji.",risks:"Próby wykonane, ograniczenia sprawdzone.",approval:"reviewed",sourceId:basis.sources[0].key,approvalNote:"W projekcie jawnie dopuszczono obydwa warianty.",hours,days,crew:"2",laborBasis:"Testowy obmiar 20 m² i 5 m³.",costs:Object.fromEntries(ALTERNATIVE_COSTS.map(([k],i)=>[k,{amount:i===0?amount:"0",basis:i===0?"Cennik testowy, całość bez transportu":"Nie dotyczy w testowym zakresie"}])) as AltOption["costs"],costReviewed:true});
const draft=():AltDraft=>({rowIds:[id(1),id(2)],scope:"Ten sam obmiar i wymagania jakościowe dla obu robót.",scopeReviewed:true,options:[option("A1","120.50","10","2"),option("B1","80","12","1")]});
describe("technical alternatives, not another estimate",()=>{
 it("binds saved revision, unique current source and exact confirmed scope, calculates both at 30/r-g without markup",()=>{
  expect(basis.sources).toHaveLength(1);expect(basis.sources[0]).toMatchObject({documentId:id(102),version:2,pageLabel:4});
  expect(basis.rows.map(r=>r.id)).toEqual([id(1),id(2)]);
  const before=JSON.stringify(input);const r=compareAlternatives(draft(),basis);
  expect(r).toMatchObject({ok:true,savedCents:112500,savedLaborRate:29,deltaCents:1950,daysDelta:-1,approved:true,scopeOnly:true,results:[{total:42050,laborCents:30000,productivity:10},{total:44000,laborCents:36000,productivity:20}]});
  expect(JSON.stringify(input)).toBe(before);
 });
 it("blocks stale document, pending clarification, unsaved and mismatched estimate",()=>{
  for(const args of [[key,6,0,true],[key,7,1,true],[key,7,0,false],["[]",7,0,true]] as const)expect(alternativeBasis(input,args[0],args[1],args[2],args[3],docs).ok).toBe(false);
  expect(alternativeBasis(input,key,7,0,true,[...docs,{...docs[1],id:id(104),version:3}]).ok).toBe(false);
 });
 it("concept is not approved, cannot provide approval delta nor use old or fabricated evidence",()=>{
  const d=draft();d.options[1]={...d.options[1],approval:"concept",sourceId:""};expect(compareAlternatives(d,basis)).toMatchObject({ok:true,approved:false,deltaCents:null,daysDelta:null});
  const bad=draft();bad.options[1].sourceId="made up";expect(compareAlternatives(bad,basis).ok).toBe(false);
  const ambiguous=[...docs,{...docs[1],id:id(104)}],b=alternativeBasis(input,projectDocumentKey(ambiguous),7,0,true,ambiguous);expect(b).toMatchObject({ok:true,sources:[]});if(b.ok)expect(compareAlternatives(draft(),b).ok).toBe(false);
 });
 it("requires matching scope and quantities, rejects duplicates, unreviewed and excluded items",()=>{
  for(const d of [{...draft(),rowIds:[id(1),id(1)]},{...draft(),rowIds:[id(3)]},{...draft(),scopeReviewed:false},{...draft(),rowIds:[id(4)]}])expect(compareAlternatives(d,basis).ok).toBe(false);
  const overlap={...input,rows:[row(1),row(2,{reference:"PZT 1"}),row(5)]};
  const b=alternativeBasis(overlap,key,7,0,true,docs);expect(b).toMatchObject({ok:true,rows:[{id:id(5)}]});
 });
 it("unknown/zero without explanation, impossible productivity, duplicate technology and unreviewed cost block result",()=>{
  const invalid=[(o:AltOption)=>o.costs.material.amount="",(o:AltOption)=>o.costs.service.basis="",(o:AltOption)=>o.hours="1000",(o:AltOption)=>o.days="0",(o:AltOption)=>o.crew="1.5",(o:AltOption)=>o.costReviewed=false,(o:AltOption)=>o.name="A1",(o:AltOption)=>o.hours="0",(o:AltOption)=>o.costs.service.amount="-1"];
  for(const change of invalid){const d=draft();change(d.options[1]);expect(compareAlternatives(d,basis).ok).toBe(false);}
  const d=draft();d.options[1].crew="0";d.options[1].hours="0";d.options[1].laborBasis="Całość zewnętrzna w usłudze testowej.";d.options[1].costs.service={amount:"200.01",basis:"Kompletna usługa zewnętrzna"};expect(compareAlternatives(d,basis)).toMatchObject({ok:true,results:[{total:42050},{total:28001,laborCents:0}]});
 });
});
