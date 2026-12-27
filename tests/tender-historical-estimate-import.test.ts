import {describe,it,expect} from 'vitest';
import {calculateEstimates,type EstimateInput,type EstimateRow} from '../lib/tenders/estimates';
import {parseHistoricalEstimateImport} from '../lib/tenders/historical-estimate-import';
const externalId='2026/BZP 00000001/01',procedureUrl='https://ezamowienia.gov.pl/mp-client/search/list/ocds-148610-11111111-2222-3333-4444-555555555555',identity={externalId,procedureUrl};
const row:EstimateRow={id:'a',label:'Obsługa inwestycji',reference:'Kosztorys, wiersz 12',unit:'kpl',quantity:1,source:'added',applies_to:['boq','design','full'],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:100.005,pricing_state:'confirmed',shared_cost_basis:'Wspólne uzgodnione koszty budowy we wcześniejszym arkuszu.',price_reference:'Wcześniejszy plik, wartości szacunkowe'};
const payload={format:'tenderloop-historical-estimate-v1',externalId,procedureUrl,sourceFile:'example.xlsx',sourceSha256:'a'.repeat(64),sourceDate:'2026-12-22',expectedTotalsCents:{boq:10000,design:10000,full:10000},originalLineCents:{a:10000},estimate:{rows:[row],labor_rate:30,overhead:0,profit:0}};
describe('historical priced estimate import',()=>{
 it('retains three source totals and a one-grosz transparent original rounding difference without modifying prices or approval',()=>{
  const parsed=parseHistoricalEstimateImport(payload,identity)!;expect(parsed).not.toBeNull();expect(parsed.estimate).toMatchObject({revision:0,scope_checks:{},overhead:0,profit:0});expect(parsed.totals).toEqual({boq:100,design:100,full:100});expect(parsed.recalculated).toEqual({boq:100.01,design:100.01,full:100.01});expect(parsed.roundingRows).toBe(1);expect(parsed.estimate.rows[0].other).toBe(row.other);expect(parsed.estimate.rows[0].note).toContain('100.00 zł');
 });
 it('rejects wrong or contradictory identities, source amount mismatch, hidden fields, markups, negative quantities and fake line rounding',()=>{
  expect(parseHistoricalEstimateImport(payload,{externalId:'2026/BZP 00000002/01',procedureUrl:null})).toBeNull();expect(parseHistoricalEstimateImport(payload,{externalId:'2026/BZP 00000002/01',procedureUrl})).toBeNull();
  for(const x of [{...payload,originalLineCents:{a:9998},expectedTotalsCents:{boq:9998,design:9998,full:9998}},{...payload,expectedTotalsCents:{...payload.expectedTotalsCents,full:10001}},{...payload,estimate:{...payload.estimate,profit:20}},{...payload,estimate:{...payload.estimate,rows:[{...row,quantity:-1}]}},{...payload,estimate:{...payload.estimate,rows:[{...row,cost_recipe:{}}]}}])expect(parseHistoricalEstimateImport(x,identity)).toBeNull();
 });
 it('retains orange shared cost across variants only with explicit source and basis; missing FULL counterpart remains a blocking review',()=>{
  const fixture=(rows:EstimateRow[]):EstimateInput=>({rows,labor_rate:30,overhead:0,profit:0});
  expect(calculateEstimates(fixture([row])).issues.some(i=>i.code==='invalid_value')).toBe(false);
  expect(calculateEstimates(fixture([{...row,shared_cost_basis:null}])).issues.some(i=>i.code==='invalid_value')).toBe(true);
  const r={...row,applies_to:['boq'],id:'x',reference:'unique'};const res=calculateEstimates(fixture([row,r]));expect(res.variants.boq.pricedSubtotal).toBe(200.02);expect(res.variants.full.status).toBe('incomplete');expect(res.issues.some(i=>i.rowId==='x'&&i.code==='unreconciled_scope')).toBe(true);
 });
});
