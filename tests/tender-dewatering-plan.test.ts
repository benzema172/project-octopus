import {expect,test} from "vitest";
import {calculateDewateringPlan,dewateringPlanMatches,describeDewateringPlan,type DewateringPlan,type DewateringOption} from "../lib/tenders/dewatering-plan";
import {calculateEstimates,exportEstimateCsv,type EstimateRow} from "../lib/tenders/estimates";
import {compareEstimateRevisions} from "../lib/tenders/estimate-review";
import {exportEstimateWorkbook} from "../lib/tenders/estimate-workbook";
import {read} from "xlsx";
const pump:DewateringOption={method:"pump",label:"Pakiet pomp testowy",suitability:"confirmed",technicalEvidence:"Potwierdzenie syntetyczne, nie projekt",source:"Stawki tylko do testu",count:2,periodUnit:"day",periods:14,rate:150,installationHours:10,operationHours:20,removalHours:5,installationService:0,operatorService:0,removalService:0,energy:500,mobilization:350,monitoring:200,discharge:300,additional:100};
const wellpoint:DewateringOption={...pump,method:"wellpoint",label:"Igłofiltry testowe",suitability:"unknown",technicalEvidence:"Niepotwierdzona alternatywa",count:1,rate:400,installationHours:0,installationService:500};
const plan:DewateringPlan={version:1,quantity:137,unit:"m³",zone:"S-03 strefa A",kind:"groundwater",options:[pump,wellpoint],selected:0,reviewed:true};
const c=calculateDewateringPlan(plan,30)!;
const row:EstimateRow={id:"P1",label:"Odwodnienie",unit:"m³",quantity:137,source:"boq",applies_to:["boq","design","full"],material:0,labor_hours:c.laborUnit,equipment:c.equipmentUnit,dewatering_plan:plan,transport:0,disposal:0,other:c.otherUnit,pricing_state:"confirmed"};
const input={rows:[row],labor_rate:30,overhead:0,profit:0};
test("prices selected package alone; alternatives remain evidence, hourly real cost remains dynamic",()=>{
 expect(c.selected).toMatchObject({rental:4200,equipment:5050,laborHours:35,laborCost:1050,other:600,total:6700});
 expect(c.options[1].total).toBe(8300);
 expect(calculateEstimates(input).variants.full.directCost).toBe(6700);
 expect(calculateEstimates({...input,labor_rate:40}).variants.full.directCost).toBe(7050);
 expect(exportEstimateCsv(input,"full")).toContain("Igłofiltry testowe");
 expect(describeDewateringPlan(plan,30)).toContain("6700 zł");
 const wb=read(exportEstimateWorkbook(input),{type:"array"});
 expect(Object.values(wb.Sheets).some(sheet=>Object.values(sheet).some(v=>typeof v==="object"&&String(v?.v??"").includes("Igłofiltry testowe")))).toBe(true);
});
test("rejects unconfirmed selected method, incorrect service double count or invalid mode",()=>{
 expect(calculateDewateringPlan({...plan,selected:1},30)).toBeNull();
 expect(calculateDewateringPlan({...plan,selected:1},30,false)?.selected.suitability).toBe("unknown");
 for(const patch of [{installationService:100},{operatorService:100},{removalService:100},{rate:null},{method:"bypass"},{technicalEvidence:""},{suitability:"excluded"},{count:1.5}]){
  expect(calculateDewateringPlan({...plan,options:[{...pump,...patch}]},30)).toBeNull();
 }
});
test("detects duplicate selected packs for same zone, but separate wastewater bypass is legitimate",()=>{
 const other={...row,id:"P2",dewatering_plan:{...plan,zone:"  S-03  STREFA  A "}};
 expect(calculateEstimates({...input,rows:[row,other]}).variants.full.total).toBeNull();
 const bypass={...plan,kind:"wastewater" as const,options:[{...pump,method:"bypass" as const}]};
 expect(calculateEstimates({...input,rows:[row,{...row,id:"P3",label:"Przepompowanie ścieków",dewatering_plan:bypass}]}).variants.full.directCost).toBe(13400);
});
test("mismatch, stale qty, cost override, or combined V50 equipment plan rejects final price",()=>{
 for(const patch of [{quantity:138},{equipment:1},{labor_hours:1},{other:0},{equipment_plan:{}}]){
  expect(calculateEstimates({...input,rows:[{...row,...patch}]}).variants.full.total).toBeNull();
 }
 expect(dewateringPlanMatches(plan,137,"m³",c.equipmentUnit,c.laborUnit,c.otherUnit)).toBe(true);
 expect(compareEstimateRevisions(input,{...input,rows:[{...row,dewatering_plan:{...plan,options:[{...pump,source:"Nowy dowód"},wellpoint]}}]}).full.rows[0].changes).toContain("Kalkulacja odwodnienia");
});
