import {it,expect,describe} from 'vitest';
import {requiredPlanHint,prioritizedPlanTargets,matchRequiredPlan,type PlanFactCase} from '../lib/tenders/required-plan-evidence';
import type {PlanForecast} from '../lib/tenders/plan-forecast';
const now=new Date('2026-12-27T19:00:00Z'),ref='2026/BZP 00000001/03/P',notice='2026/BZP 00000002/01',url='https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/'+encodeURIComponent(notice),source='https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?bzpNoticeNumber=2026%2FBZP+00000001%2F03%2FP#page=2';
const t:PlanFactCase={id:'a',source:'bzp',external_id:notice,title:'Modernizacja szkoły',buyer:'Gmina Test',published_at:'2026-12-20T08:00:00Z',offer_deadline:'2027-01-05T08:00:00Z',source_url:url,latitude:52.81,longitude:17.2,location_accuracy_km:.2,location_review_status:'located',location_review_source:'GUGiK'};
const origins=[{tender_id:'a',detail:{notice_external_id:notice,source_url:url,original_plan_reference:{ref,positions:['1.1.1'],positionsIncomplete:false}}}];
const row={ref,family:'2026/BZP 00000001',version:3,position:'1.1.1',planYear:2026,publicationDate:'2026-12-18',title:t.title,amountNet:500000,period:'IV kwartał',change:'none' as const,page:2,source};
const snap:PlanForecast={checkedAt:'2026-12-27T19:00:00Z',plans:[{ref,publisher:'Gmina Test',sourceId:'test',publicationDate:'2026-12-18',planYear:2026,sha256:'a'.repeat(64),warnings:[],records:[row]}],unavailable:[],deferred:0};
describe('exact required plan evidence',()=>{
 it('selects independently located active exact plan sources, not buyer location or unverified scope',()=>{expect(requiredPlanHint(t,origins)?.position).toBe('1.1.1');expect(prioritizedPlanTargets([{case:t,origins,center:{center_lat:52.808,center_lon:17.199,radius_km:60}}],now)[0].ref).toBe(ref);expect(prioritizedPlanTargets([{case:{...t,latitude:52.2,longitude:21},origins,center:{center_lat:52.808,center_lon:17.199,radius_km:60}}],now)).toEqual([]);expect(requiredPlanHint({...t,source_url:'https://example.test'},origins)).toBeNull();});
 it('matches exact plan title, publisher, ref, position, page, checked SHA and no later edition',()=>{const h=requiredPlanHint(t,origins)!;expect(matchRequiredPlan(h,[snap])).toMatchObject({amount:500000,source});expect(matchRequiredPlan(h,[{...snap,initial:true}])).toBeNull();expect(matchRequiredPlan(h,[{...snap,plans:[{...snap.plans[0],publisher:'Inny zamawiający'}]}])).toBeNull();expect(matchRequiredPlan(h,[{...snap,plans:[{...snap.plans[0],records:[{...row,title:'Inna szkoła'}]}]}])).toBeNull();expect(matchRequiredPlan(h,[{...snap,plans:[{...snap.plans[0],records:[{...row,change:'withdrawn'}]}]}])).toBeNull();expect(matchRequiredPlan(h,[snap,{...snap,plans:[{...snap.plans[0],ref:'2026/BZP 00000001/04/P'}]}])).toBeNull();});
 it('retains a verified exact target despite warnings on other explicit rows, never on a target or unread page',()=>{const h=requiredPlanHint(t,origins)!;const withWarnings=(warnings:string[])=>({...snap,plans:[{...snap.plans[0],warnings}]});expect(matchRequiredPlan(h,[withWarnings(['Strona 2, poz. 1.1.4: niejednoznaczny lub niepełny wiersz; sprawdź ręcznie.'])])).toMatchObject({amount:500000});for(const w of ['Strona 2, poz. 1.1.1: niejednoznaczny lub niepełny wiersz; sprawdź ręcznie.','Strona 3: brak nagłówków tabeli, pominięto pozycje.','Limit 100 pozycji — podgląd częściowy.','inny błąd'])expect(matchRequiredPlan(h,[withWarnings([w])])).toBeNull();});
});

describe('recovered exact original plan anchor',()=>{
 it('uses a hashed recheck only when the original had no plan, rejects conflicts',()=>{
  const original={tender_id:'a',kind:'source_added',detail:{source_url:url,notice_external_id:notice}};
  const rechecked={tender_id:'a',kind:'required_fact_source_checked',detail:{state:'matched',source_sha256:'a'.repeat(64),source_url:url,notice_external_id:notice,notice_title:t.title,notice_buyer_name:t.buyer,notice_published_at:t.published_at,original_plan_reference:{ref,positions:['1.1.1'],positionsIncomplete:false}}};
  expect(requiredPlanHint(t,[original,rechecked])?.ref).toBe(ref);
  expect(requiredPlanHint(t,[original,{...rechecked,detail:{...rechecked.detail,source_sha256:'bad'}}])).toBeNull();
  expect(requiredPlanHint(t,[original,rechecked,rechecked])).toBeNull();
 });
});

 it('matches the explicitly cited position title even if the actual procedure title has a clause or subtitle',()=>{
  const name='Modernizacja szkoły',c={...t,title:name+' – poprawa warunków nauki'};
  const hint=requiredPlanHint(c,[{tender_id:'a',detail:{source_url:url,notice_external_id:notice,notice_title:c.title,original_plan_reference:{ref,positions:['1.1.1'],positionsIncomplete:false,positionTitle:name}}}]);
  expect(hint?.title).toBe(name);expect(matchRequiredPlan(hint!,[snap])?.amount).toBe(500000);
 });
