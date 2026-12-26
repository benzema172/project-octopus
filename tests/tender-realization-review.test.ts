import {describe,it,expect} from "vitest";
import {frozenRealizationRecord,projectRealizationBasis,solveRealization,actualHoursCost,actualCents,parseActualTsv,ACTUAL_TSV_HEADER,type ActualDraft,type ActualEntry} from "../lib/tenders/realization-review";
import type {FreezeRecord} from "../lib/tenders/offer-package-freeze";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
const freeze:FreezeRecord={schema:1,revision:3,documentKey:"[]",offerAnchor:"2027-01-05T08:00:00Z",bookRecordedAt:"2026-12-25T09:00:00Z",recordedAt:"2026-12-26T23:30:00Z",recordedBy:"actor",zip:{sha256:"b".repeat(64),size:101,members:[{name:"oferta.txt",size:5,sha256:"a".repeat(64)}]},signature:{status:"checked",basis:"Ręczna kontrola"}};
const row=(id:string,q:number,patch:Partial<EstimateRow>):EstimateRow=>({id,label:"Robota "+id,reference:"PZT "+id,document_revision:"R2",unit:"m³",quantity:q,source:"boq",applies_to:["boq","design","full"],material:12,labor_hours:1,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed",...patch});
const input:EstimateInput={revision:3,overhead:20,profit:25,labor_rate:30,rows:[row("A",10,{}),row("B",5,{material:80,labor_hours:0,equipment:20})]};
const basis=projectRealizationBasis(input,freeze)!;
const now=Date.parse("2027-02-01T10:00:00Z");
const common={date:"2027-01-10",basis:"Dokument syntetyczny",reason:"Zmiana ceny"};
const entries:ActualEntry[]=[
 {...common,document:"FV 1",line:"1",rowId:"A",category:"material",mode:"invoice",net:15000,hours:null,rate:null},
 {...common,document:"RG 1",line:"1",rowId:"A",category:"labor",mode:"hours",net:28000,hours:8,rate:3500},
 {...common,document:"FV 1",line:"2",rowId:"B",category:"equipment",mode:"invoice",net:11000,hours:null,rate:null},
 {...common,document:"FV 2",line:"1",rowId:null,category:"other",mode:"invoice",net:5000,hours:null,rate:null}
];
const draft:ActualDraft={signed:true,contractDay:"2027-01-06",asOf:"2027-02-01",contractBasis:"Umowa testowa",entries,completed:[{rowId:"A",basis:"Rozliczono wszystkie koszty A"}],extraReviewed:false};
describe("frozen realization comparison",()=>{
 it("selects only exact saved freeze, projects immutable net direct rows with no margins",()=>{
  expect(frozenRealizationRecord({offer_package_freezes:[freeze]},3,freeze.zip.sha256,freeze.recordedAt)).toEqual(freeze);
  expect(frozenRealizationRecord({offer_package_freezes:[freeze]},4,freeze.zip.sha256,freeze.recordedAt)).toBeNull();
  expect(frozenRealizationRecord({offer_package_freezes:[freeze,freeze]},3,freeze.zip.sha256,freeze.recordedAt)).toBeNull();
  expect(projectRealizationBasis({...input,revision:4},freeze)).toBeNull();
  expect(basis).toMatchObject({revision:3,total:92000,rows:[{id:"A",total:42000,laborHours:10,costs:{material:12000,labor:30000}},{id:"B",total:50000,laborHours:0,costs:{material:40000,equipment:10000}}]});
 });
 it("recognizes complete rows, keeps unknown partial components distinct, separate extras and hour delta",()=>{
  const r=solveRealization(draft,basis,now);expect(r.ok).toBe(true);if(!r.ok)throw Error(r.error);
  expect(r).toMatchObject({plannedTotal:92000,actualTotal:59000,completedPlan:42000,completedActual:43000,completedDelta:1000,extraTotal:5000,final:false,finalDelta:null});
  expect(r.comparisons[0]).toMatchObject({actual:43000,delta:1000,hours:8,laborHoursDelta:-2});
  expect(r.comparisons[1]).toMatchObject({actual:11000,delta:null,hours:null,components:[{category:"material",actual:null,delta:null},{category:"labor",actual:null,delta:null},{category:"equipment",actual:11000,delta:null},{category:"transport",actual:null,delta:null},{category:"disposal",actual:null,delta:null},{category:"other",actual:null,delta:null}]});
  const final=solveRealization({...draft,completed:[...draft.completed,{rowId:"B",basis:"Jawnie potwierdzone pełne rozliczenie"}],extraReviewed:true},basis,now);
  expect(final).toMatchObject({ok:true,final:true,finalDelta:-33000,completedDelta:-38000});
 });
 it("rejects normalized duplicate document item, competing labor basis, unknown row and wrong dates",()=>{
  const bad=[{...draft,signed:false},{...draft,contractDay:"2026-12-26"},{...draft,asOf:"2027-02-02"},{...draft,entries:[...entries,{...entries[0],document:" fv  1 ",line:" 1 "}]},{...draft,entries:[...entries,{...entries[0],document:"FV 4",category:"labor"}]},{...draft,entries:[{...entries[0],rowId:"X"}]},{...draft,entries:[{...entries[1],net:27000}]},{...draft,entries:[{...entries[0],date:"2027-01-05"}]},{...draft,completed:[...draft.completed,draft.completed[0]]}];
  for(const x of bad)expect(solveRealization(x,basis,now).ok).toBe(false);
  expect(actualHoursCost(1.125,3500)).toBe(3938);expect(actualCents("1,23")).toBe(123);expect(actualCents("1.234")).toBeNull();
 });
 it("reads exact TSV metadata, forbids overlap and reuses the same validation",()=>{
  const t=ACTUAL_TSV_HEADER+"\nFV 5\t1\t2027-01-11\tA\tmaterial\tinvoice\t150,00\t\t\tDowód\tOpis\nRG 2\t1\t2027-01-11\tA\tlabor\thours\t\t8\t35\tDowód\tOpis";
  const x=parseActualTsv(t);expect(x.ok).toBe(true);if(!x.ok)throw Error(x.error);
  expect(x.entries.map(e=>e.net)).toEqual([15000,28000]);expect(solveRealization({...draft,entries:x.entries},basis,now).ok).toBe(true);
  expect(parseActualTsv(t.replace("\t8\t35","\t8\txyz")).ok).toBe(false);expect(parseActualTsv(t.replace("\thours\t\t8","\thours\t5\t8")).ok).toBe(false);
  expect(solveRealization({...draft,entries:[...x.entries,...x.entries]},basis,now).ok).toBe(false);
 });
});
