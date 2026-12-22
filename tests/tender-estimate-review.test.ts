import {describe,it,expect} from "vitest";
import {calculateEstimates,type EstimateInput,type EstimateRow} from "../lib/tenders/estimates";
import {compareEstimateRevisions,estimateBreakdown} from "../lib/tenders/estimate-review";
import {exportEstimateWorkbook} from "../lib/tenders/estimate-workbook";
import {read} from "xlsx";
const base=(patch:Partial<EstimateRow>={}):EstimateRow=>({id:"A",label:"Rura",unit:"m",quantity:10,source:"boq",applies_to:["boq","design","full"],material:10,labor_hours:1,equipment:20,transport:5,disposal:2,other:3,pricing_state:"confirmed",...patch});
const estimate=(rows:EstimateRow[],patch:Partial<EstimateInput>={}):EstimateInput=>({rows,labor_rate:30,overhead:0,profit:0,revision:1,...patch});
describe("TenderLoop revision comparison",()=>{
  it("explains quantities, unit rates, membership and global labor cost, not just totals",()=>{
    const old=estimate([base(),base({id:"B",label:"Zasypka",quantity:5})]);
    const next=estimate([base({quantity:12,equipment:25,document_revision:"R2"}),base({id:"C",label:"Pompy",source:"added",applies_to:["full"],quantity:1})],{revision:2,labor_rate:35,overhead:10,profit:10});
    const comparison=compareEstimateRevisions(old,next).full;
    expect(comparison.beforeDirect).toBe(1050);
    expect(comparison.afterDirect).toBe(1035);
    expect(comparison.directDelta).toBe(-15);
    expect(comparison.rows).toHaveLength(3);
    expect(comparison.rows[0]).toMatchObject({kind:"Zmieniono",beforeQuantity:10,afterQuantity:12,beforeUnitCost:70,afterUnitCost:80,delta:260});
    expect(comparison.rows[0].changes).toEqual(expect.arrayContaining(["Ilość","Sprzęt","Wersja dokumentu","Stawka robocizny"]));
    expect(comparison.rows[1]).toMatchObject({kind:"Usunięto",beforeCost:350,afterCost:0,delta:-350});
    expect(comparison.rows[2]).toMatchObject({kind:"Dodano",beforeCost:0,afterCost:75,delta:75});
    expect(comparison.offerDelta).toBeCloseTo(202.35);
  });
  it("never treats unconfirmed prices as zero even when a row was added or removed",()=>{
    const old=estimate([base(),base({id:"B",pricing_state:"pending"})]);
    const next=estimate([base(),base({id:"C",pricing_state:"pending"})]);
    const result=compareEstimateRevisions(old,next).full;
    expect(result.directDelta).toBeNull();
    expect(result.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:"B",beforeCost:null,afterCost:0,delta:null}),expect.objectContaining({id:"C",beforeCost:0,afterCost:null,delta:null})]));
  });
  it("distinguishes changing a row's variant membership from matching a renamed ID",()=>{
    const old=estimate([base(),base({id:"B",label:"Drugie",quantity:1})]);
    const next=estimate([base(),base({id:"B",label:"Drugie",quantity:1,applies_to:["boq","design"],full_scope_note:"Rozliczono w A"})]);
    const result=compareEstimateRevisions(old,next);
    expect(result.full.rows[0]).toMatchObject({id:"B",kind:"Usunięto",delta:-70});
    expect(result.boq.rows[0].changes).toContain("Przypisanie wariantów");
  });
  it("cost categories reconcile exactly including rounding and exclude pending lines",()=>{
    const input=estimate([base({quantity:1,material:0.005,labor_hours:0,equipment:0.005,transport:0,disposal:0,other:0}),base({id:"B",pricing_state:"pending"})]);
    const result=calculateEstimates(input),breakdown=estimateBreakdown(result,"full",30);
    expect(breakdown).toMatchObject({material:.01,equipment:.01,rounding:-.01,labor:0,transport:0,disposal:0,other:0});
    expect(Object.values(breakdown).reduce((a,b)=>a+b,0)).toBeCloseTo(result.variants.full.pricedSubtotal);
  });
  it("exports historical comparison without turning missing values into zeros, and links it from summary",()=>{
    const previous=estimate([base()],{revision:2});
    const current=estimate([base({quantity:12}),base({id:"B",source:"added",applies_to:["full"],pricing_state:"pending"})],{revision:3});
    const wb=read(exportEstimateWorkbook(current,previous),{type:"array"});
    const sheet=wb.Sheets["Porównanie rewizji"];
    expect(wb.Sheets.Podsumowanie.C5.l.Target).toBe("#'Porównanie rewizji'!A1");
    expect(sheet.A2.l.Target).toBe("#'Podsumowanie'!A1");
    expect(sheet.D4.v).toBe(140);
    expect(sheet.D6).toBeUndefined();
    expect(sheet.N12).toBeUndefined();
    expect(wb.Sheets.Podsumowanie.B13.v).toBe(120);
  });
});

describe("TenderLoop construction cost review",()=>{
  it("does not mistake mentioning pumps for pricing them; requires linked confirmed rows or an explanation",()=>{
    const excav=base({label:"Wykop liniowy z odwodnieniem",note:"Pompy wymagane",quantity:10});
    const pump=base({id:"P",label:"Wynajem pomp",source:"added",applies_to:["full"],pricing_state:"pending"});
    const input=estimate([excav,pump],{scope_checks:{dewatering:{state:"included",note:"Pompa P",row_ids:["P"]}}});
    const result=calculateEstimates(input);
    expect(result.variants.full.total).toBeNull();
    expect(result.issues).toContainEqual(expect.objectContaining({code:"pending_scope_check",path:"scope_checks.dewatering"}));
    expect(result.variants.boq.total).toBe(700);
    const all=["haul","spoil","dewatering","shoring","backfill","restoration","survey","site_cost"];
    const choices=Object.fromEntries(all.map(k=>[k,{state:"not_applicable" as const,note:"Syntetyczna decyzja kontrolna"}]));
    const confirmed=estimate([excav,{...pump,pricing_state:"confirmed"}],{scope_checks:{...choices,dewatering:{state:"included",note:"Pompy rozliczone w P",row_ids:["P"]}}});
    expect(calculateEstimates(confirmed).variants.full.total).toBe(1400);
    const deleted={...confirmed,rows:[excav]};
    expect(calculateEstimates(deleted).issues).toContainEqual(expect.objectContaining({code:"pending_scope_check",path:"scope_checks.dewatering"}));
    const wb=read(exportEstimateWorkbook(confirmed),{type:"array"});
    expect(Object.values(wb.Sheets["Braki i zakres"]).map(cell=>cell?.v)).toContain("Pompy rozliczone w P");
  });
  it("rejects malformed or missing scope decision evidence",()=>{
    const input=estimate([base({label:"Rurociąg"})],{scope_checks:{sanitary_test:{state:"not_applicable",note:" "}}});
    expect(calculateEstimates(input).issues).toContainEqual(expect.objectContaining({code:"invalid_value",path:"scope_checks"}));
  });
});
