import {describe,it,expect} from "vitest";
import {calculateCostRecipe,type CostRecipe} from "../lib/tenders/cost-recipe";
import type {EstimateInput,EstimateRow} from "../lib/tenders/estimates";
import {collectMaterialDemand,materialConversion,convertMaterialGroup,consolidateMaterialGroup,materialDemandReport,materialDemandCsv} from "../lib/tenders/material-demand";
const base:EstimateRow={id:"A",label:"Montaż",reference:"PZT 1",document_revision:"R2",unit:"m",quantity:1,source:"boq",applies_to:["boq","full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"pending"};
function row(id:string,name:string,unit:string,consumption:number,waste:number,increment:number,delivery:"included"|"separate"="included",quantity=1):EstimateRow{
 const r={...base,id,label:"Montaż "+id,quantity};
 const recipe:CostRecipe={version:1,label:r.label,unit:r.unit,quantity,materials:[{name,unit,consumption,waste,purchaseIncrement:increment,price:13.33,delivery,source:"Prywatna cena wewnętrzna"}],labor:[],noMaterialReason:"",noLaborReason:"Bez robocizny",transport:0,deliveryNote:"Sprawdzona dostawa",reviewed:true};
 const c=calculateCostRecipe(recipe)!;
 return {...r,cost_recipe:recipe,material:c.materialUnit,labor_hours:c.unitHours};
}
const input=(rows:EstimateRow[]):EstimateInput=>({rows,revision:7,labor_rate:30,overhead:20,profit:25});
describe("material demand from saved FULL",()=>{
 it("converts only identical dimensions with explicit factors, not density or package/piece",()=>{
  expect(materialConversion("t","kg")).toBe(1000);expect(materialConversion("cm","m")).toBe(.01);expect(materialConversion("cm2","m²")).toBe(.0001);expect(materialConversion("l","m3")).toBe(.001);expect(materialConversion("szt","szt.")).toBe(1);
  for(const [a,b] of [["t","m³"],["opak.","szt."],["m","m²"],["M","m"],["kpl.","szt."],["ml","kg"]])expect(materialConversion(a,b)).toBeNull();
 });
 it("reconciles required quantities, loss and packages in a compatible reviewed group; no private prices",()=>{
  // Row 1: 20 kg net + 1 waste -> 24 kg. Row 2: 0.010 t net + 0.001 waste -> 0.012 t.
  // Combined 32 kg needed, 36 separately, new 6 kg package => 36, same. Different 4 kg package => 32, 4 fewer.
  const scan=collectMaterialDemand(input([row("A","Kruszywo 0–16","kg",20,5,6),row("B","Kruszywo 0–16","t",.01,10,.006)]));
  expect(scan.groups).toHaveLength(1);expect(scan.components).toBe(2);const group=scan.groups[0],x=convertMaterialGroup(group,"kg")!;
  expect(x.net).toBeCloseTo(30);expect(x.loss).toBeCloseTo(2);expect(x.required).toBeCloseTo(32);expect(x.separatePurchase).toBeCloseTo(36);expect(x.commonIncrement).toBeCloseTo(6);
  expect(x.sources[1]).toMatchObject({rowId:"B",materialIndex:0,factor:1000,unit:"t",delivery:"included",pricingPending:true});
  const c=consolidateMaterialGroup(group,{unit:"kg",increment:4,confirmed:true})!;
  expect(c).toMatchObject({packages:8,purchase:32,quantityDifference:4});
  expect(consolidateMaterialGroup(group,{unit:"kg",increment:8,confirmed:true})).toMatchObject({packages:4,purchase:32});
  expect(consolidateMaterialGroup(group,{unit:"kg",increment:10,confirmed:true})).toMatchObject({purchase:40,quantityDifference:-4});
  expect(consolidateMaterialGroup(group,{unit:"m³",increment:1,confirmed:true})).toBeNull();
  const report=materialDemandReport(scan,{[group.id]:{unit:"kg",increment:4,confirmed:true}},"[]","2026-12-26T10:00:00Z")!;
  expect(report.coverage).toMatchObject({confirmedGroups:1,unreviewedGroups:0});expect(report.partial).toBe(false);
  expect(JSON.stringify(report)).not.toContain("13.33");expect(JSON.stringify(report)).not.toContain("Prywatna cena");expect(materialDemandCsv(report)).toContain('"32";"36";"4";"8";"32";"4"');
 });
 it("does not merge different specification, unit family or delivery; missing, invalid, duplicates and labor-only are separately reported",()=>{
  const labor={...base,id:"L",label:"Usługa",cost_recipe:{...row("Z","Rura DN100","m",1,0,1).cost_recipe!,label:"Usługa",materials:[],noMaterialReason:"Usługa bez materiałów"},material:0};
  const scan=collectMaterialDemand(input([row("A","Rura DN100 PN10","m",10,0,6),row("B","Rura DN100 PN16","m",10,0,6),row("C","Rura DN100 PN10","cm",1000,0,600,"separate"),row("D","Rura DN100 PN10","szt.",3,0,1),row("E","Rura DN100 PN10","opak.",2,0,1),{...base,id:"M"},{...row("I","Rura DN100 PN10","m",1,0,1),quantity:2},row("X","Rura DN100 PN10","m",1,0,1),row("X","Rura DN100 PN10","m",1,0,1),labor,{...row("O","Rura DN100 PN10","m",1,0,1),applies_to:["boq"]}]));
  expect(scan.fullRows).toBe(10);expect(scan.groups).toHaveLength(4);expect(scan.components).toBe(4);
  expect(scan.issues.map(i=>i.reason)).toEqual(["unsupported_unit","missing_recipe","invalid_recipe","duplicate_row","duplicate_row"]);expect(scan.laborOnlyRows).toHaveLength(1);
  const a=scan.groups.find(g=>g.family==="pieces")!;
  expect(consolidateMaterialGroup(a,{unit:"szt.",increment:0,confirmed:true})).toBeNull();expect(consolidateMaterialGroup(a,{unit:"szt.",increment:0.5,confirmed:true})).toBeNull();
  const report=materialDemandReport(scan,{[a.id]:{unit:"szt.",increment:1,confirmed:true}},"[]","2026-12-26T10:00:00Z")!;
  expect(report.partial).toBe(true);expect(report.confirmed).toHaveLength(1);expect(report.unreviewed).toHaveLength(3);expect(report.issues).toHaveLength(5);
 });
 it("preserves mismatched packaging as unknown, rounds once above requirement and protects CSV from formula injection",()=>{
  const scan=collectMaterialDemand(input([row("A","=Materiał test","m",.3,0,.2),row("B","=Materiał test","cm",20,0,30)]));
  const g=scan.groups[0],x=convertMaterialGroup(g,"m")!;expect(x.commonIncrement).toBeNull();expect(x.required).toBeCloseTo(.5);expect(x.separatePurchase).toBeCloseTo(.7);
  const c=consolidateMaterialGroup(g,{unit:"m",increment:.3,confirmed:true})!;expect(c.packages).toBe(2);expect(c.purchase).toBeCloseTo(.6);expect(c.quantityDifference).toBeCloseTo(.1);
  const report=materialDemandReport(scan,{[g.id]:{unit:"m",increment:.3,confirmed:true}},"[]","2026-12-26T10:00:00Z")!;
  expect(materialDemandCsv(report)).toContain('"\'=Materiał test"');
  expect(consolidateMaterialGroup(g,{unit:"m",increment:NaN,confirmed:true})).toBeNull();
  expect(consolidateMaterialGroup(g,{unit:"m",increment:1e-20,confirmed:true})).toBeNull();
  expect(collectMaterialDemand({...input([]),revision:0}).rejected).toBe(true);
 });
});
