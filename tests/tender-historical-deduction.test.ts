import {describe,it,expect} from "vitest";
import {calculateEstimates,exportEstimateCsv,ESTIMATE_VARIANTS,type EstimateInput,type EstimateRow} from "../lib/tenders/estimates";
import {parseHistoricalEstimateImport} from "../lib/tenders/historical-estimate-import";
import {signedGrosz,readHistoricalDeduction,type HistoricalDeduction} from "../lib/tenders/historical-deduction";
import {estimateBreakdown} from "../lib/tenders/estimate-review";
import {groupedEstimateCosts} from "../lib/tenders/estimate-grouping";
import {bulkEstimateBlock,previewBulkEstimateEdit} from "../lib/tenders/bulk-estimate-edit";
import {drawingEstimateIndex} from "../lib/tenders/drawing-estimate-links";
import {reviewEstimateCompletion} from "../lib/tenders/estimate-completion";
import {exportEstimateWorkbook} from "../lib/tenders/estimate-workbook";
import {read} from "xlsx";
import {reviewEstimateQuantities} from "../lib/tenders/quantity-agent";
const sourceFile="source.xlsx",sourceSha256="a".repeat(64),sourceDate="2026-12-22",price_reference=sourceFile+"; "+sourceDate+"; historyczne";
const base:EstimateRow={id:"base",label:"Podbudowa betonowa 12 cm",unit:"m2",quantity:145,source:"boq",applies_to:[...ESTIMATE_VARIANTS],reference:"Pozycje, 314",material:24.9707,labor_hours:0.145,equipment:1.448,transport:0,disposal:0,other:0,pricing_state:"confirmed",price_reference};
const rates={material:2.0706,labor_hours:0.009,equipment:0.1208,transport:0,disposal:0,other:0};
const proof:HistoricalDeduction={version:1,sourceFile,sourceSha256,sourceDate,sourceRow:355,baseRowId:base.id,sourceReference:"Pozycje, 315",sourceQuantity:-290,sourceLaborRate:30,sourceLineCents:-71381,unit:"m2",rates};
const credit:EstimateRow={id:"credit",label:"Podbudowa betonowa – dodatek za 1 cm",unit:"m2",quantity:-290,source:"boq",applies_to:[...ESTIMATE_VARIANTS],reference:proof.sourceReference,...rates,pricing_state:"confirmed",price_reference,historical_deduction:proof};
const input=(rows:EstimateRow[]=[base,credit]):EstimateInput=>({rows,labor_rate:30,overhead:0,profit:0,revision:1});
const externalId="2026/BZP 00000001/01",procedureUrl="https://ezamowienia.gov.pl/mp-client/search/list/ocds-148610-11111111-2222-3333-4444-555555555555",identity={externalId,procedureUrl};
const historical={format:"tenderloop-historical-estimate-v1",externalId,procedureUrl,sourceFile,sourceSha256,sourceDate,expectedTotalsCents:{boq:374765,design:374765,full:374765},originalLineCents:{base:446146,credit:-71381},estimate:{rows:[base,credit],labor_rate:30,overhead:0,profit:0}};
describe("documented historical negative adjustment",()=>{
 it("preserves exact signed quantity, individual rounded credit, every subtotal and component group",()=>{
  expect(signedGrosz(-1.005)).toBe(-101);expect(readHistoricalDeduction(proof)).toEqual(proof);
  const r=calculateEstimates(input());
  for(const v of ESTIMATE_VARIANTS){
   expect(r.variants[v].rows.map(l=>l.lineCost)).toEqual([4461.46,-713.81]);
   expect(r.variants[v].directCost).toBe(3747.65);
   expect(Object.values(estimateBreakdown(r,v,30)).reduce((a,b)=>a+b,0)).toBeCloseTo(3747.65,7);
   expect(groupedEstimateCosts(r.variants[v],[base,credit])).toMatchObject({reconciled:true,subtotalCents:374765,complete:true});
  }
  expect(exportEstimateCsv(input(),"full")).toContain("-713,81");expect(exportEstimateCsv(input(),"full")).toContain("Korekta ujemna z archiwum");
  const book=read(exportEstimateWorkbook(input()),{type:"array"});
  for(const name of ["Przedmiar","Projekt","Pełny zakres"]){expect(book.Sheets[name].E5.v).toBe(-290);expect(book.Sheets[name].N5.v).toBe(-713.81);expect(book.Sheets[name].O5.v).toContain("Korekta ujemna z archiwum");}
 });
 it("rejects arbitrary negative values, malformed proof, changed source amount, rate, quantity or unit",()=>{
  const models=[{...credit,historical_deduction:undefined},{...credit,quantity:-291},{...credit,unit:"m3"},{...credit,material:2.5},{...credit,historical_deduction:{...proof,sourceLineCents:-71380}},{...credit,historical_deduction:{...proof,sourceSha256:"wrong"}},{...credit,source:"added" as const},{...credit,pricing_state:"pending" as const}];
  for(const row of models){const r=calculateEstimates(input([base,row]));expect(r.status).toBe("incomplete");for(const v of ESTIMATE_VARIANTS){expect(r.variants[v].total).toBeNull();expect(r.variants[v].rows.map(l=>l.row.id)).not.toContain("credit");}}
 });
 it("requires a real priced same-source parent in all variants and rejects repeated or excess deductions",()=>{
  const models=[[credit],[{...base,unit:"m3"},credit],[{...base,price_reference:"unrelated"},credit],[{...base,applies_to:["boq","full"]},credit],[{...base,quantity:1},credit],[base,credit,{...credit,id:"duplicate"}],[base,{...base,id:"base"},credit]];
  for(const rows of models){const r=calculateEstimates(input(rows));expect(r.status).toBe("incomplete");for(const v of ESTIMATE_VARIANTS){expect(r.variants[v].total).toBeNull();expect(r.variants[v].rows.map(l=>l.row.id)).not.toContain("credit");}}
 });
 it("blocks aggregate distinct deductions that exceed their common base; keeps labor recalculation signed",()=>{
  const other={...credit,id:"credit2",historical_deduction:{...proof,sourceRow:356,sourceQuantity:-290}},small={...base,quantity:25};
  expect(calculateEstimates(input([small,credit,other])).status).toBe("incomplete");
  expect(calculateEstimates({...input(),labor_rate:40}).variants.boq.rows[1].lineCost).toBe(-739.91);
 });
 it("retains archive source totals only when row proof matches archive identity, does not claim ready for offer",()=>{
  const p=parseHistoricalEstimateImport(historical,identity);
  expect(p?.totals).toEqual({boq:3747.65,design:3747.65,full:3747.65});
  expect(p?.recalculated).toEqual(p?.totals);
  expect(p?.estimate.revision).toBe(0);
  expect(p?.estimate.rows[1].historical_deduction).toEqual(proof);
  expect(parseHistoricalEstimateImport({...historical,sourceSha256:"b".repeat(64)},identity)).toBeNull();
  expect(parseHistoricalEstimateImport({...historical,originalLineCents:{base:446146,credit:-71380}},identity)).toBeNull();
 });
 it("excludes credit from physical drawing and quantity matches, blocks bulk repricing, no false negative-quantity error",()=>{
  expect(drawingEstimateIndex(input()).rows.map(r=>r.id)).toEqual(["base"]);
  expect(bulkEstimateBlock(credit)).toContain("Korekta");
  expect(previewBulkEstimateEdit(input(),"full",["credit"],{field:"material",mode:"set",value:100}).ok).toBe(false);
  expect(reviewEstimateCompletion(input()).problems.some(p=>p.rowId==="credit"&&p.message.includes("dodatni obmiar"))).toBe(false);
  expect(reviewEstimateQuantities([], [base,credit])).toMatchObject({results:[],fullRows:1});
 });
});
