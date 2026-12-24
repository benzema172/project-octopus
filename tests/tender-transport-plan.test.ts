import {expect,test} from "vitest";
import {calculateTransportPlan,describeTransportPlan,transportPlanMatches,type TransportPlan} from "../lib/tenders/transport-plan";
import {calculateEstimates,exportEstimateCsv,type EstimateRow} from "../lib/tenders/estimates";
import {compareEstimateRevisions} from "../lib/tenders/estimate-review";
import {exportEstimateWorkbook} from "../lib/tenders/estimate-workbook";
import {read} from "xlsx";
const plan:TransportPlan={version:1,quantity:138.9,unit:"m³",material:"Urobek testowy",volume:138.9,swell:1.2,density:1.5,billing:"km",capacity:12,payload:15,loadedKm:8,returnKm:8,rate:5,tollsPerTrip:10,loadingMode:"elsewhere",loadingCost:0,disposalMode:"tonne",disposalRate:25,route:"Trasa syntetyczna A–B–A",source:"Test matematyczny, załadunek S-1",disposalSource:"Syntetyczna opłata za tonę",reviewed:true};
const c=calculateTransportPlan(plan)!;
const row:EstimateRow={id:"P1",label:"Wykop",unit:"m³",quantity:138.9,source:"boq",applies_to:["boq","design","full"],material:0,labor_hours:0,equipment:0,transport:c.transportUnit,transport_plan:plan,disposal:c.disposalUnit,other:0,pricing_state:"confirmed"};
const input={rows:[row],labor_rate:30,overhead:0,profit:0};
test("dimension and mass caps select full trips and separate actual waste fee",()=>{
 expect(c.looseM3).toBeCloseTo(166.68);expect(c.massT).toBeCloseTo(250.02);
 expect(c).toMatchObject({usableCapacity:10,trips:17,totalKm:272,base:1360,tolls:170,loading:0,transportTotal:1530,disposalTotal:6250.5,total:7780.5});
 expect(calculateEstimates(input).variants.full.directCost).toBe(7780.5);
 expect(describeTransportPlan(plan)).toContain("17 kursów");
 expect(exportEstimateCsv(input,"full")).toContain("17 kursów");
 const wb=read(exportEstimateWorkbook(input),{type:"array"});
 expect(Object.values(wb.Sheets).some(sheet=>Object.values(sheet).some(v=>typeof v==="object"&&String(v?.v??"").includes("17 kursów")))).toBe(true);
});
test("volume binds instead of payload; exact boundary and one partial trip; per-trip rate not charged by km",()=>{
 const p={...plan,volume:20,swell:1.2,density:1.2,payload:50,capacity:12,billing:"trip",rate:100,loadingMode:"separate",loadingCost:40,disposalMode:"m3",disposalRate:3};
 expect(calculateTransportPlan(p)).toMatchObject({trips:2,base:200,tolls:20,loading:40,transportTotal:260,disposalTotal:72});
 expect(calculateTransportPlan({...p,volume:20.001})?.trips).toBe(3);
 expect(calculateTransportPlan({...p,volume:0.001})?.trips).toBe(1);
});
test("included delivery never creates fictitious trips or duplicates carrier rates or disposal",()=>{
 const included={...plan,billing:"included",capacity:null,payload:null,loadedKm:null,returnKm:null,rate:0,tollsPerTrip:0,disposalMode:"included",disposalRate:0};
 expect(calculateTransportPlan(included)).toMatchObject({trips:null,totalKm:null,transportTotal:0,disposalTotal:0});
 for(const patch of [{rate:10},{capacity:12},{disposalRate:20},{loadingCost:30},{source:""}])expect(calculateTransportPlan({...included,...patch})).toBeNull();
 for(const patch of [{capacity:0},{payload:null},{loadedKm:0},{returnKm:null},{swell:0.8},{density:0},{reviewed:false},{volume:null},{unexpected:1}])expect(calculateTransportPlan({...plan,...patch})).toBeNull();
});
test("server-side stale or tampered transport and waste prices remain unpriced; export and revision retain evidence",()=>{
 expect(transportPlanMatches(plan,138.9,"m³",c.transportUnit,c.disposalUnit)).toBe(true);
 for(const patch of [{quantity:139},{transport:1},{disposal:1},{unit:"t"}])expect(calculateEstimates({...input,rows:[{...row,...patch}]}).variants.full.directCost).toBeNull();
 expect(calculateEstimates({...input,rows:[{...row,transport_plan:undefined}]}).variants.full.directCost).toBe(7780.5);
 expect(compareEstimateRevisions(input,{...input,rows:[{...row,transport_plan:{...plan,source:"Inne źródło"}}]}).full.rows[0].changes).toContain("Kalkulacja transportu i odbioru");
});
