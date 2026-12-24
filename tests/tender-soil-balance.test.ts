import {expect,test} from "vitest";
import {calculateSoilBalance,describeSoilBalance,reviewSoilLinks,type SoilBalance} from "../lib/tenders/soil-balance";
import {calculateEstimates,exportEstimateCsv,type EstimateRow} from "../lib/tenders/estimates";
import {calculateTransportPlan,type TransportPlan} from "../lib/tenders/transport-plan";
import {exportEstimateWorkbook} from "../lib/tenders/estimate-workbook";
import {compareEstimateRevisions} from "../lib/tenders/estimate-review";
import {read} from "xlsx";
const balance:SoilBalance={version:1,quantity:138.9,unit:"m³",bank:138.9,unsuitable:20,reuseBank:60,retainBank:10,reuseCompactedRatio:0.9,fillCompacted:100,importLooseFactor:1.2,exportSwell:1.2,exportRowId:"H1",exportMode:"transport_plan",importRowId:"I1",importBasis:"loose",source:"Syntetyczny projekt i warunki gruntu",allocationNote:"Odzysk i pozostawienie testowe; wywóz i dowóz odrębnie",reviewed:true};
const transport:TransportPlan={version:1,quantity:68.9,unit:"m³",material:"Urobek testowy",volume:68.9,swell:1.2,density:1.5,billing:"trip",capacity:12,payload:15,loadedKm:8,returnKm:8,rate:100,tollsPerTrip:0,loadingMode:"elsewhere",loadingCost:0,disposalMode:"tonne",disposalRate:25,route:"Trasa testowa",source:"Test matematyczny",disposalSource:"Syntetyczna opłata",reviewed:true};
const haul=calculateTransportPlan(transport)!;
const row=(id:string,label:string,quantity:number,patch:Partial<EstimateRow>={}):EstimateRow=>({id,label,quantity,unit:"m³",source:"boq",applies_to:["boq","design","full"],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0,pricing_state:"confirmed",...patch});
const excavation=row("E1","Wykop",138.9,{soil_balance:balance,labor_hours:1});
const out=row("H1","Wywóz",68.9,{transport_plan:transport,transport:haul.transportUnit,disposal:haul.disposalUnit});
const incoming=row("I1","Grunt dowożony",55.2,{material:12});
const input={rows:[excavation,out,incoming],labor_rate:30,overhead:0,profit:0};
test("distinguishes bank, loose and compacted volumes; unsuitable remains exported",()=>{
 const c=calculateSoilBalance(balance)!;
 expect(c).toMatchObject({bank:138.9,unsuitable:20,reuseBank:60,retainBank:10,exportBank:68.9,reuseCompacted:54,fillCompacted:100,importCompacted:46});
 expect(c.exportLoose).toBeCloseTo(82.68);expect(c.importLoose).toBeCloseTo(55.2);
 expect(calculateEstimates(input).variants.full.directCost).toBeCloseTo(138.9*30+haul.total+55.2*12);
 expect(exportEstimateCsv(input,"full")).toContain("Bilans mas");
 const book=read(exportEstimateWorkbook(input),{type:"array"});
 expect(Object.values(book.Sheets).some(sheet=>Object.values(sheet).some(v=>typeof v==="object"&&String(v?.v??"").includes("dowóz 46 m³")))).toBe(true);
 expect(describeSoilBalance(balance)).toContain("68.9 m³");
});
test("rejects exceeding excavation, unsuitable reused, overfill, changed m³ obmiar and unreviewed calculation",()=>{
 for(const patch of [{unsuitable:80},{reuseBank:139},{retainBank:69},{fillCompacted:50},{quantity:189.83},{reviewed:false},{source:""},{exportMode:["manual"]},{bank:-1}]){
  expect(calculateSoilBalance({...balance,...patch})).toBeNull();
 }
});
test("missing link or mismatched transport volume, import quantity, or variant membership makes quote incomplete",()=>{
 const variants=[
 [excavation,incoming],
 [excavation,out,{...incoming,quantity:46}],
 [excavation,{...out,applies_to:["full"],full_scope_note:null},incoming],
 [excavation,{...out,transport_plan:{...transport,volume:70}},incoming],
 [{...excavation,soil_balance:{...balance,exportMode:"none" as const,exportRowId:null}},out,incoming],
 ];
 for(const rows of variants)expect(calculateEstimates({...input,rows}).variants.boq.total).toBeNull();
 const stale=calculateEstimates({...input,rows:[{...excavation,quantity:189.83},out,incoming]});
 expect(stale.variants.full.total).toBeNull();
 expect(stale.issues).toContainEqual(expect.objectContaining({path:"rows.0.soil_balance"}));
});
test("a reused export or import row is rejected for distinct balance groups; no automatic pricing",()=>{
 const second={...excavation,id:"E2"};
 expect(reviewSoilLinks([excavation,second,out,incoming],new Set(["E1","E2","H1","I1"]),"full")).toEqual(expect.arrayContaining([expect.objectContaining({rowId:"E2",message:expect.stringContaining("więcej niż jeden")})]));
 const changed={...excavation,soil_balance:{...balance,allocationNote:"Dodatkowe potwierdzenie"}};
 expect(compareEstimateRevisions(input,{...input,rows:[changed,out,incoming]}).full.rows[0].changes).toContain("Bilans mas ziemnych");
});
