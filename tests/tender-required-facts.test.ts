import {describe,it,expect} from 'vitest';
import {requiredFacts,displayedRequiredFacts,summarizeRequiredFacts,requiredFactBreakdown,updateFactProjection,factsFromProjection,type RequiredFactCase} from '../lib/tenders/required-facts';
const base:RequiredFactCase={id:'a',title:'Budowa testowa',status:'new',source:'bzp',external_id:'2026/BZP 00000001/01',source_url:'https://ezamowienia.gov.pl/test',offer_deadline:'2027-01-05T08:00:00Z',work_location:'Łekno',latitude:52.839,longitude:17.295,location_accuracy_km:.2,location_review_status:'located',location_review_source:'GUGiK PRNG',value_pln:10000,value_basis:'net',value_kind:'official_estimate',value_evidence:'Wartość netto 10 000 PLN',value_source_url:'https://ezamowienia.gov.pl/test',value_recorded_at:'2026-12-27T09:00:00Z'};
describe('TenderLoop required facts',()=>{
 it('requires independently evidenced fields and never guesses zero',()=>{expect(requiredFacts(base).complete).toBe(true);const f=requiredFacts({...base,value_pln:null,offer_deadline:null,location_review_status:'ambiguous'});expect(f.complete).toBe(false);expect(f.date.state).toBe('missing');expect(f.amount.state).toBe('missing');expect(f.amount.amount).toBeUndefined();expect(f.location.state).toBe('review');});
 it('does not imply validity from amount or source-less coordinates',()=>{const f=requiredFacts({...base,value_evidence:null,location_review_source:null,source_url:null});expect([f.date.state,f.amount.state,f.location.state]).toEqual(['review','review','review']);});
 it('shows documented plan net distinctly from official value',()=>{const f=requiredFacts({...base,value_pln:null,planned_value_pln:12345,planned_value_plan_ref:'2026/BZP 00000001/01/P',planned_value_position:'1.1.1',planned_value_source_url:'https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00000001%2F01%2FP',planned_value_evidence:'1.1.1 12 345 PLN',planned_value_recorded_at:'2026-12-27T09:00:00Z'});expect(f.amount).toMatchObject({kind:'plan',basis:'net',amount:12345,state:'review'});expect(f.complete).toBe(false);});
 it('reports exact partial coverage and missing fields',()=>{const s=summarizeRequiredFacts([base,{...base,id:'b',offer_deadline:null,value_pln:null,work_location:null,latitude:null,longitude:null}],3);expect(s).toMatchObject({read:2,total:3,partial:true,counts:{complete:1,date:1,amount:1,location:1}});});
});

describe('detected plan candidates',()=>{it('shows exact read plan as provisional, never confirmation and never overriding official value',()=>{const p={amount:420000,source:'https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00000001%2F01%2FP#page=2',ref:'2026/BZP 00000001/01/P',position:'1.1.1',page:2,title:base.title,publisher:'Gmina',sha256:'a'.repeat(64),observedAt:'2026-12-27T09:00:00Z'};const a=requiredFacts({...base,value_pln:null},p);expect(a.amount).toMatchObject({amount:420000,basis:'net',kind:'plan',state:'review'});expect(a.complete).toBe(false);expect(requiredFacts(base,p).amount).toMatchObject({amount:10000,kind:'official',state:'known'});});});

describe('review breakdown and fact-page projection',()=>{
 it('distinguishes known area and partial sets from missing or unverified coordinates, never invents a pin',()=>{
  const area=requiredFacts({...base,location_review_status:'area',work_location:'Poznań – obszar miasta',latitude:null,longitude:null,location_accuracy_km:null});
  const point={label:'Łekno',latitude:52.839,longitude:17.295,accuracy_km:.2,simc:'0928270',registry:'GUGiK PRNG',source:'Oficjalny opis'};
  const partial=requiredFacts({...base,worksite_set:{completeness:'partial',expected_count:2,points:[point],unresolved:['Nieustalona druga lokalizacja']}});
  expect(area.location).toMatchObject({state:'review',locationKind:'area',label:expect.stringContaining('bez dokładnej pinezki')});
  expect(partial.location).toMatchObject({state:'review',locationKind:'partial_set',label:expect.stringContaining('1 miejsc do ustalenia')});
  const completeSet={completeness:'complete',expected_count:2,points:[point,{...point,label:'Wągrowiec',simc:'0928250'}],unresolved:[]};
  expect(requiredFacts({...base,worksite_set:completeSet,source_url:null}).location).toMatchObject({state:'review',locationKind:'complete_set'});
  expect(requiredFacts({...base,worksite_set:completeSet}).location).toMatchObject({state:'known',locationKind:'complete_set'});
  const none=requiredFacts({...base,work_location:null,latitude:null,longitude:null,location_accuracy_km:null});
  const noSource=requiredFacts({...base,location_review_source:null});
  const breakdown=requiredFactBreakdown([area,partial,none,noSource]);
  expect(breakdown).toMatchObject({areaOrPartial:2,locationMissing:1,locationUnverified:1});
 });
 it('keeps plan-only separate from missing and unverified values in the same amount review count',()=>{
  const plan=requiredFacts({...base,value_pln:null,planned_value_pln:12345,planned_value_plan_ref:'2026/BZP 00000001/01/P',planned_value_position:'1.1.1',planned_value_source_url:'https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00000001%2F01%2FP',planned_value_evidence:'1.1.1 12 345 PLN',planned_value_recorded_at:'2026-12-27T09:00:00Z'});
  const missing=requiredFacts({...base,value_pln:null});
  const unverified=requiredFacts({...base,value_evidence:null});
  expect(requiredFactBreakdown([requiredFacts(base),plan,missing,unverified])).toMatchObject({amountPlan:1,amountMissing:1,amountUnverified:1});
 });
 it('retains independently read pages, replaces refreshed pages and drops all other generations',()=>{
  const a=requiredFacts(base),b=requiredFacts({...base,id:'b'}),c=requiredFacts({...base,id:'c'});
  let v=updateFactProjection(null,'w:1',0,[a]);v=updateFactProjection(v,'w:1',1,[b,c]);
  expect([...factsFromProjection(v,'w:1').keys()]).toEqual(['a','b','c']);
  v=updateFactProjection(v,'w:1',1,[c]);expect([...factsFromProjection(v,'w:1').keys()]).toEqual(['a','c']);
  expect(factsFromProjection(v,'w:2').size).toBe(0);
  v=updateFactProjection(v,'other:1',0,[b]);expect([...factsFromProjection(v,'other:1').keys()]).toEqual(['b']);
 });
});

it("keeps the detected plan identical across the card, facts and decision brief, only for this case and only where amount is absent",()=>{
 const missing={...base,value_pln:null};
 const projection=requiredFacts(missing,{amount:420000,source:"https://ezamowienia.gov.pl/test#page=2",ref:"2026/BZP 00000001/01/P",position:"1.1.1",page:2,title:base.title,publisher:"Gmina",sha256:"a".repeat(64),observedAt:"2026-12-27T09:00:00Z"});
 expect(displayedRequiredFacts(missing,projection).amount).toEqual(projection.amount);
 expect(displayedRequiredFacts(missing,projection).complete).toBe(false);
 expect(displayedRequiredFacts({...missing,id:"other"},projection).amount.state).toBe("missing");
 expect(displayedRequiredFacts(base,projection).amount).toMatchObject({kind:"official",amount:10000});
 expect(displayedRequiredFacts({...base,value_evidence:null},projection).amount).toMatchObject({state:"review",label:"Kwota bez pełnego potwierdzenia źródła"});
});
