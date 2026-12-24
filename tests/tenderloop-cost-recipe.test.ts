import {describe,it,expect} from "vitest";
import {calculateCostRecipe,costRecipeMatches,describeCostRecipe,type CostRecipe} from "../lib/tenders/cost-recipe";
import {calculateEstimates,exportEstimateCsv,type EstimateRow} from "../lib/tenders/estimates";
import {compareEstimateRevisions} from "../lib/tenders/estimate-review";
const recipe:CostRecipe={version:1,label:"Kostka brukowa",unit:"m2",quantity:100,materials:[{name:"Kostka",unit:"m2",consumption:1,waste:5,purchaseIncrement:2,price:50,delivery:"included",source:"Oferta dostawcy 20.12.2026"},{name:"Podsypka",unit:"t",consumption:0.03,waste:10,purchaseIncrement:0,price:120,delivery:"separate",source:"Założenie obmiaru, oferta netto"}],labor:[{name:"Ułożenie",hours:0.8,source:"Wydajność własna"},{name:"Zagęszczenie",hours:0.2,source:"Wydajność własna"}],noMaterialReason:"",noLaborReason:"",transport:3,deliveryNote:"Kostka z dostawą, podsypka osobno 300 zł; bez ponownego dowozu kostki.",reviewed:true};
const config=(r:EstimateRow)=>({rows:[r],labor_rate:30,overhead:0,profit:0});
function row(p=recipe):EstimateRow{const c=calculateCostRecipe(p)!;return {id:"r",label:p.label,unit:p.unit,quantity:p.quantity,source:"boq",applies_to:["boq","design","full"],material:c.materialUnit,labor_hours:c.unitHours,equipment:2,transport:p.transport,disposal:1,other:0,pricing_state:"confirmed",cost_recipe:p};}
describe("cost recipe",()=>{
 it("accounts for actual material waste and whole purchase increments before unit price",()=>{
  const c=calculateCostRecipe(recipe)!;
  expect(c.materials[0]).toMatchObject({net:100,loss:5,required:105,purchased:106,packages:53,cost:5300});
  expect(c.materials[1].purchased).toBeCloseTo(3.3);expect(c.materials[1].cost).toBe(396);
  expect(c.materialTotal).toBe(5696);expect(c.materialUnit).toBe(56.96);expect(c.totalHours).toBe(100);
 });
 it("does not add recipe twice, preserves 3 variants and existing equipment/transport/soil charges",()=>{
  const result=calculateEstimates(config(row()));
  expect(Object.keys(result.variants)).toEqual(["boq","design","full"]);
  for(const v of Object.values(result.variants))expect(v.pricedSubtotal).toBe(9296);
  expect(result.variants.full.rows[0].row.cost_recipe).toEqual(recipe);
 });
 it("invalidates stale obmiar, material price, work hours, transport and duplicate pricing basis",()=>{
  const r=row();expect(costRecipeMatches(recipe,r)).toBe(true);
  for(const patch of [{quantity:101},{material:57},{labor_hours:0.5},{transport:0},{unit:"m3"},{label:"Inna kostka"},{dewatering_plan:{}},{material_purchase_basis:{}}]){
   expect(calculateEstimates(config({...r,...patch} as EstimateRow)).issues.some(i=>i.path.endsWith(".cost_recipe"))).toBe(true);
  }
 });
 it("recalculates reusable recipe for changed obmiar; permits explicit zero materials and labour only with justification",()=>{
  expect(calculateCostRecipe({...recipe,quantity:10})?.materials[0].purchased).toBe(12);
  expect(calculateCostRecipe({...recipe,materials:[],labor:[]})).toBeNull();
  expect(calculateCostRecipe({...recipe,materials:[],labor:[],noMaterialReason:"Usługa zewnętrzna w innych kosztach",noLaborReason:"Usługa zewnętrzna w innych kosztach"})).toMatchObject({materialTotal:0,totalHours:0});
 });
 it("rejects duplicated components, incomplete provenance, unreviewed delivery, negative or excessive values",()=>{
  for(const bad of [{...recipe,materials:[recipe.materials[0],recipe.materials[0]]},{...recipe,labor:[recipe.labor[0],recipe.labor[0]]},{...recipe,deliveryNote:""},{...recipe,reviewed:false},{...recipe,materials:[{...recipe.materials[0],waste:-1}]},{...recipe,materials:[{...recipe.materials[0],source:""}]},{...recipe,quantity:Infinity}])expect(calculateCostRecipe(bad)).toBeNull();
 });
 it("shows sources and recipe evidence in export and revision comparison",()=>{
  expect(describeCostRecipe(recipe,30)).toContain("dostawa w cenie");
  expect(exportEstimateCsv(config(row()),"full")).toContain("Receptura");
  const old=row();const p={...recipe,deliveryNote:"Zmienione uzasadnienie osobnego transportu podsypki."};
  expect(compareEstimateRevisions(config(old),config(row(p))).full.rows[0].changes).toContain("Receptura materiału i robocizny");
 });
});
