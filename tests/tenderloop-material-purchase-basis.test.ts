import {describe,it,expect} from "vitest";
import {read,utils} from "xlsx";
import {calculateEstimates,exportEstimateCsv,type EstimateInput,type EstimateRow} from "../lib/tenders/estimates";
import {exportEstimateWorkbook} from "../lib/tenders/estimate-workbook";
import {compareEstimateRevisions} from "../lib/tenders/estimate-review";
import {selectMaterialPurchaseBasis,materialPurchaseBasisMatches,validMaterialPurchaseBasis,validPurchaseDate} from "../lib/tenders/material-purchase-basis";
const row:EstimateRow={id:"P1",label:"Rura PE100",unit:"m",quantity:15,source:"boq",applies_to:["boq","design","full"],material:15,labor_hours:0.1,equipment:2,transport:1,disposal:0,other:0,pricing_state:"confirmed",price_reference:"Koszty pozostałe: test"};
const sample={id:"private-observation",invoiceNumber:"PRIVATE-INVOICE",lineNumber:2,date:"2026-01-02",quantity:10,unit:"m",unitPriceNet:12.3,currency:"PLN",material:"Rura PE100"};
const note="Dostawa w cenie, transport dotyczy osobnego wywozu.";
const choice=selectMaterialPurchaseBasis(sample,row,"included",note,true)!;
const next={...row,material:choice.unitPriceNet,material_purchase_basis:choice};
const estimate=(r:EstimateRow):EstimateInput=>({rows:[r],labor_rate:30,overhead:0,profit:0});
describe("Historical material purchase scope",()=>{
 it("copies price only, without private invoice identity, provider record or historical purchased quantity",()=>{
  expect(choice).toEqual({version:1,material:row.label,unit:row.unit,date:sample.date,unitPriceNet:12.3,quantity:15,transport:1,delivery:"included",deliveryNote:note,reviewed:true});
  expect(JSON.stringify(choice)).not.toContain("PRIVATE-INVOICE");expect(JSON.stringify(choice)).not.toContain("private-observation");
  expect(materialPurchaseBasisMatches(choice,next)).toBe(true);
  expect(next).toMatchObject({quantity:15,labor_hours:.1,equipment:2,transport:1,price_reference:row.price_reference});
  expect(calculateEstimates(estimate(next)).variants.full.directCost).toBe(274.5);
 });
 it("refuses other currency, mismatch, missing delivery review, malformed date, invalid amount",()=>{
  for(const s of [{...sample,currency:"EUR"},{...sample,unit:"szt"},{...sample,material:"Rura PE100 inna"},{...sample,date:"2026-02-31"},{...sample,unitPriceNet:NaN},{...sample,quantity:0}])expect(selectMaterialPurchaseBasis(s,row,"included",note,true)).toBeNull();
  expect(selectMaterialPurchaseBasis(sample,row,"unknown",note,true)).toBeNull();
  expect(selectMaterialPurchaseBasis(sample,row,"excluded","",true)).toBeNull();
  expect(selectMaterialPurchaseBasis(sample,row,"included",note,false)).toBeNull();
  expect(validPurchaseDate("2024-02-29")).toBe(true);expect(validPurchaseDate("2026-02-29")).toBe(false);
 });
 it("stale quantity/unit/label/material/transport cannot save or total; rejects private extra fields",()=>{
  for(const r of [{...next,quantity:16},{...next,unit:"mb"},{...next,label:"Rura inna"},{...next,material:12.4},{...next,transport:2}]){
   expect(materialPurchaseBasisMatches(choice,r)).toBe(false);
   expect(calculateEstimates(estimate(r)).issues.some(i=>i.path.endsWith("material_purchase_basis")&&i.severity==="error")).toBe(true);
  }
  expect(validMaterialPurchaseBasis({...choice,invoiceNumber:"PRIVATE"})).toBe(false);
  expect(validMaterialPurchaseBasis({...choice,reviewed:false})).toBe(false);
  expect(calculateEstimates(estimate({...next,material_purchase_basis:undefined})).variants.full.directCost).toBe(274.5);
 });
 it("exports historical basis and delivery review, preserves reference, detects revision changes",()=>{
  const input=estimate(next),csv=exportEstimateCsv(input,"full");
  expect(csv).toContain("Cena materiału z własnego zakupu");expect(csv).toContain(note);expect(csv).toContain(row.price_reference);
  const wb=read(exportEstimateWorkbook(input),{type:"array"}),cells=utils.sheet_to_json(wb.Sheets["Pełny zakres"],{header:1});
  expect(JSON.stringify(cells)).toContain(note);expect(JSON.stringify(cells)).not.toContain(sample.invoiceNumber);
  expect(compareEstimateRevisions(estimate(row),input).full.rows[0].changes).toContain("Historyczna cena materiału i dostawa");
 });
});
