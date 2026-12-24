import {expect,test} from "vitest";
import {calculateEquipmentPlan,describeEquipmentPlan,equipmentPlanMatches,type EquipmentPlan} from "../lib/tenders/equipment-plan";
import {calculateEstimates,exportEstimateCsv,type EstimateRow} from "../lib/tenders/estimates";
import {compareEstimateRevisions} from "../lib/tenders/estimate-review";
import {exportEstimateWorkbook} from "../lib/tenders/estimate-workbook";
import {read} from "xlsx";
const group={label:"Pompa (test)",count:2,periodUnit:"day" as const,periods:14,rate:150,operatorMode:"elsewhere" as const,operatorCost:0,fuelMode:"included" as const,fuelCost:0,source:"Syntetyczna stawka, operator w R-1"};
const plan:EquipmentPlan={version:1,quantity:137,unit:"m³",groups:[group,{...group,label:"Minikoparka (test)",count:1,periodUnit:"hour",periods:2.5,rate:100,operatorMode:"separate",operatorCost:90,fuelMode:"separate",fuelCost:40}],mobilization:350,mobilizationNote:"Jednorazowy koszt testowy",reviewed:true};
const c=calculateEquipmentPlan(plan)!;
const row:EstimateRow={id:"P1",label:"Roboty ziemne",unit:"m³",quantity:137,source:"boq",applies_to:["boq","design","full"],material:0,labor_hours:0,equipment:c.unitCost,equipment_plan:plan,transport:0,disposal:0,other:0,pricing_state:"confirmed"};
const input={rows:[row],labor_rate:30,overhead:0,profit:0};
test("prices machine count × hours/days, separate operator/fuel and mobilization once, no unit-price rounding loss",()=>{
 expect(c).toMatchObject({rental:4450,operator:90,fuel:40,mobilization:350,total:4930,groups:[{rental:4200,total:4200},{rental:250,operator:90,fuel:40,total:380}]});
 expect(calculateEstimates(input).variants.full.directCost).toBe(4930);
 expect(equipmentPlanMatches(plan,137,"m³",4930/137)).toBe(true);
 expect(describeEquipmentPlan(plan)).toContain("Mobilizacja 350 zł");
 expect(exportEstimateCsv(input,"full")).toContain("Minikoparka (test)");
 const wb=read(exportEstimateWorkbook(input),{type:"array"});
 expect(wb.Sheets.FULL??wb.Sheets["Pełny zakres"]??wb.Sheets[wb.SheetNames[3]]).toBeDefined();
 expect(Object.values(wb.Sheets).some(sheet=>Object.values(sheet).some(v=>typeof v==="object"&&String(v?.v??"").includes("Minikoparka (test)")))).toBe(true);
});
test("rejects unknown rates, modes, included cost duplicates, invalid extra fields and nonconfirmed payloads",()=>{
 for(const patch of [{rate:null},{operatorMode:""},{operatorCost:90},{fuelCost:40},{count:1.5},{periods:0},{unknown:1},{source:""},{operatorMode:"separate",operatorCost:0}]){
  expect(calculateEquipmentPlan({...plan,groups:[{...group,...patch}]})).toBeNull();
 }
 expect(calculateEquipmentPlan({...plan,reviewed:false})).toBeNull();
 expect(calculateEquipmentPlan({...plan,mobilization:null})).toBeNull();
});
test("changing quantity, unit or unit price invalidates calculation; legacy rows unaffected and history shows changed evidence",()=>{
 for(const change of [{quantity:138},{unit:"m"},{equipment:1}]){
  const next=calculateEstimates({...input,rows:[{...row,...change}]});
  expect(next.variants.full.directCost).toBeNull();
  expect(next.issues).toContainEqual(expect.objectContaining({path:"rows.0.equipment_plan"}));
 }
 const legacy={...row,equipment_plan:undefined};
 expect(calculateEstimates({...input,rows:[legacy]}).variants.full.directCost).toBe(4930);
 const updated={...row,equipment_plan:{...plan,mobilizationNote:"Nowe źródło"}};
 expect(compareEstimateRevisions(input,{...input,rows:[updated]}).full.rows[0].changes).toContain("Kalkulacja sprzętu");
});
