import {describe,it,expect} from "vitest";
import {sensitivityBasis,solveSensitivity,type SensitivityRule} from "../lib/tenders/cost-sensitivity";
import {calculateEquipmentPlan,type EquipmentPlan} from "../lib/tenders/equipment-plan";
import {calculateDewateringPlan,type DewateringPlan} from "../lib/tenders/dewatering-plan";
import {calculateCostRecipe,type CostRecipe} from "../lib/tenders/cost-recipe";
import {calculateEstimates,type EstimateInput,type EstimateRow} from "../lib/tenders/estimates";
const row=(id:string,q:number,patch:Partial<EstimateRow>):EstimateRow=>({id,label:"Robota "+id,reference:"PZT 1",document_revision:"R2",unit:"m³",quantity:q,source:"boq",applies_to:["boq","design","full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed",...patch});
const equipment:EquipmentPlan={version:1,quantity:137,unit:"m³",groups:[{label:"Koparka",count:2,periodUnit:"day",periods:14,rate:150,operatorMode:"elsewhere",operatorCost:0,fuelMode:"included",fuelCost:0,source:"Stawka testowa"},{label:"Minikoparka",count:1,periodUnit:"hour",periods:2.5,rate:100,operatorMode:"separate",operatorCost:90,fuelMode:"separate",fuelCost:40,source:"Stawka testowa"}],mobilization:350,mobilizationNote:"Jednorazowy koszt",reviewed:true};
const pump:DewateringPlan={version:1,quantity:137,unit:"m³",zone:"S-03 strefa A",kind:"groundwater",options:[{method:"pump",label:"Pakiet pomp",suitability:"confirmed",technicalEvidence:"Potwierdzenie syntetyczne",source:"Stawki tylko do testu",count:2,periodUnit:"day",periods:14,rate:150,installationHours:10,operationHours:20,removalHours:5,installationService:0,operatorService:0,removalService:0,energy:500,mobilization:350,monitoring:200,discharge:300,additional:100}],selected:0,reviewed:true};
const recipe:CostRecipe={version:1,label:"Robota M",unit:"m³",quantity:20,materials:[{name:"Rura DN100",unit:"m",consumption:1,waste:5,purchaseIncrement:6,price:10,delivery:"separate",source:"Cennik testowy"},{name:"Żwir",unit:"kg",consumption:2,waste:0,purchaseIncrement:0,price:2,delivery:"included",source:"Cennik testowy"}],labor:[{name:"Montaż",hours:2,source:"Wydajność testowa"}],noMaterialReason:"",noLaborReason:"",transport:5,deliveryNote:"Dostawa rur osobno, żwir w cenie",reviewed:true};
const e=calculateEquipmentPlan(equipment)!,d=calculateDewateringPlan(pump,30)!,m=calculateCostRecipe(recipe)!;
const input:EstimateInput={revision:7,overhead:20,profit:25,labor_rate:30,rows:[row("M",20,{material:m.materialUnit,labor_hours:m.unitHours,transport:5,cost_recipe:recipe}),row("E",137,{equipment:e.unitCost,equipment_plan:equipment}),row("P",137,{equipment:d.equipmentUnit,labor_hours:d.laborUnit,other:d.otherUnit,dewatering_plan:pump}),row("L",7,{material:12,equipment:5,transport:4}),row("U",5,{pricing_state:"pending"})]};
const basis=sensitivityBasis(input,"[]",7,0,true);if(!basis.ok)throw Error(basis.error);
const rule=(rowId:string,key:string,patch:Partial<SensitivityRule>={}):SensitivityRule=>({bucketId:JSON.stringify([rowId,key]),priceLow:-10,priceHigh:20,quantityLow:0,quantityHigh:0,basis:"Jawna podstawa testowa",...patch});
describe("sensitivity of saved FULL",()=>{
 it("binds exact revision, excludes uncertain rows and never creates parallel aggregate buckets",()=>{
  expect(basis).toMatchObject({revision:7,fullCents:null,excluded:[{id:"U"}],pricedSubtotalCents:1339700});
  expect(basis.lines.find(l=>l.id==="M")!.buckets.map(b=>[b.kind,b.amount])).toEqual([["material",240],["material",80],["labor",1200],["transport",100]]);
  const eq=basis.lines.find(l=>l.id==="E")!;expect(eq.buckets.map(b=>[b.kind,b.amount])).toEqual([["rental",4200],["rental",250],["fuel",40],["operator",90]]);
  expect(eq.limitations.join(" ")).toContain("paliwo w stawce najmu");
  const p=basis.lines.find(l=>l.id==="P")!;expect(p.buckets.map(b=>b.kind)).toEqual(["labor","pump","energy"]);
  expect(basis.lines.find(l=>l.id==="L")!.limitations.join(" ")).toContain("nie wydzielono paliwa");
  expect(sensitivityBasis(input,"[]",8,0,true).ok).toBe(false);expect(sensitivityBasis(input,"[]",7,1,true).ok).toBe(false);expect(sensitivityBasis(input,"[]",7,0,false).ok).toBe(false);
 });
 it("compounds rate and hours once, varies only distinct components and keeps fixed charges intact",()=>{
  const before=JSON.stringify(input);const r=solveSensitivity({name:"Ryzyko",rules:[rule("M","material-0"),rule("M","labor",{quantityLow:-20,quantityHigh:10}),rule("E","rent-0",{priceLow:0,priceHigh:0,quantityLow:-10,quantityHigh:25}),rule("E","fuel-1"),rule("P","pump",{priceLow:0,priceHigh:0,quantityLow:-10,quantityHigh:50}),rule("P","energy")]},basis);
  expect(r.ok).toBe(true);if(!r.ok)throw Error(r.error);
  expect(r.changes.map(x=>[x.lineId,x.lowDelta,x.highDelta])).toEqual([["M",-36000,43200],["E",-42400,105800],["P",-47000,220000]]);
  expect(r).toMatchObject({base:1339700,low:1214300,high:1708700,lowDelta:-125400,highDelta:369000,changedRows:3,partial:true,unadjustedRows:1});
  expect(JSON.stringify(input)).toBe(before);
  expect(calculateEstimates(input).variants.full.directCost).toBeNull();
 });
 it("rejects duplicated selector, unallocated fuel or time, invalid percent, missing basis",()=>{
  for(const rules of [[rule("E","rent-0"),rule("E","rent-0")],[rule("E","fuel-0")],[rule("M","material-0",{quantityHigh:10})],[rule("E","rent-0",{priceLow:1})],[rule("E","rent-0",{priceHigh:501})],[rule("E","rent-0",{basis:""})],[rule("E","rent-0",{priceLow:0,priceHigh:0})]])expect(solveSensitivity({name:"Test",rules},basis).ok).toBe(false);
 });
 it("excludes duplicate pumping zone and duplicate row identity instead of counting both",()=>{
  const b=sensitivityBasis({...input,rows:[...input.rows,row("P2",137,{equipment:d.equipmentUnit,labor_hours:d.laborUnit,other:d.otherUnit,dewatering_plan:pump}),{...input.rows[0]}]},"[]",7,0,true);
  expect(b.ok).toBe(true);if(!b.ok)throw Error(b.error);
  expect(b.lines.map(l=>l.id)).toEqual(["E","L"]);expect(b.excluded.map(l=>l.id)).toEqual(["M","P","U","P2","M"]);
  expect(b.fullCents).toBeNull();
 });
 it("preserves exact baseline on unchanged side and extended row rounding",()=>{
  const tiny:EstimateInput={revision:1,overhead:0,profit:0,labor_rate:30,rows:[row("A",3,{material:0.335,labor_hours:0.001,equipment:0.005})]};
  const b=sensitivityBasis(tiny,"[]",1,0,true);expect(b.ok).toBe(true);if(!b.ok)throw Error(b.error);
  const x=solveSensitivity({name:"R",rules:[rule("A","material",{priceLow:0,priceHigh:10})]},b);expect(x).toMatchObject({ok:true,base:111,low:111,high:121});
 });
});
