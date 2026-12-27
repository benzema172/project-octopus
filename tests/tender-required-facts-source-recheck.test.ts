import {describe,it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {selectRequiredBzpRechecks,validateRecheckedFact,recheckRequiredBzpFacts,type FactRecheckCase} from '../lib/tenders/required-facts-source-recheck';
import {defaults} from '../lib/tenders/policy';
import type {TenderFeedNotice} from '../lib/tenders/scanner';
const now=new Date('2026-12-27T18:00:00Z'),external_id='2026/BZP 00000002/01',reference='ocds-148610-11111111-2222-3333-4444-555555555555',source_url='https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/11111111-2222-3333-4444-555555555555',title='Remont szkoły',buyer='Gmina Test',published_at='2026-12-22T09:00:00Z',offer_deadline='2027-01-05T08:00:00Z';
const row:FactRecheckCase={id:'a',source:'bzp',external_id,reference,title,buyer,source_url,published_at,offer_deadline,latitude:52.81,longitude:17.2,location_accuracy_km:.2,status:'formal',source_revision_published_at:null,location_review_source:'GUGiK'};
const notice:TenderFeedNotice={source:'bzp',external_id,reference,title,buyer,source_url,published_at,offer_deadline,historical_offer_deadline:offer_deadline,official_value_pln:125000,official_plan_reference:{ref:'2026/BZP 00000001/03/P',positions:['1.1.1'],positionsIncomplete:false,positionTitle:title}};
describe('bounded original BZP fact recovery',()=>{
 it('prioritizes confirmed local active cases and rejects revised, already read, manually cleared or freshly scanned originals',()=>{
  const b={...row,id:'b',external_id:'2026/BZP 00000003/01',status:'new'},c={...b,id:'c',external_id:'2026/BZP 00000004/01'},far={...row,id:'far',latitude:51,longitude:21};
  expect(selectRequiredBzpRechecks([b,c,row,far],[],defaults,now).map(x=>x.id)).toEqual(['a','b']);
  const events=[{tender_id:'a',kind:'tender_value_changed',detail:{},created_at:now.toISOString()},{tender_id:'b',kind:'required_fact_source_checked',detail:{state:'matched'},created_at:now.toISOString()}];
  expect(selectRequiredBzpRechecks([row,b,c,far],events,defaults,now,[{...notice,external_id:c.external_id}])).toEqual([]);
  expect(selectRequiredBzpRechecks([{...row,source_revision_published_at:'2026-12-26T14:00:00Z'}],[],defaults,now)).toEqual([]);
 });
 it('requires exact source, identity, date and unchanged original deadline; only exposes a separate plan reference',()=>{
  expect(validateRecheckedFact(row,notice,'a'.repeat(64),offer_deadline)).toMatchObject({state:'matched',official_amount_found:true,original_plan_reference:notice.official_plan_reference});
  for(const n of [{...notice,reference:'other'},{...notice,title:'Other'},{...notice,buyer:'Other'},{...notice,published_at:'2026-12-23T09:00:00Z'},{...notice,historical_offer_deadline:'2027-01-04T08:00:00Z'}])expect(validateRecheckedFact(row,n,'a'.repeat(64),offer_deadline)).toBeNull();
  expect(validateRecheckedFact(row,notice,'a'.repeat(64),'2027-01-07T08:00:00Z')).toBeNull();
 });
 it('halts at first provider failure with no retry and records unavailable, not a fictional value',async()=>{
  const read:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ['select','eq','is','in','or','gt','order'])read[k]=vi.fn(()=>read);read.limit=vi.fn(async()=>({data:[row,{...row,id:'b',external_id:'2026/BZP 00000003/01'}],error:null}));
  const events:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ['select','eq','in'])events[k]=vi.fn(()=>events);events.limit=vi.fn(async()=>({data:[],count:0,error:null}));
  const audit={insert:vi.fn(async()=>({error:null}))},db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(events).mockReturnValueOnce(audit)};
  const fetcher=vi.fn(async()=>new Response('busy',{status:429}));
  const result=await recheckRequiredBzpFacts({db:db as unknown as Parameters<typeof recheckRequiredBzpFacts>[0]['db'],workspaceId:'tenant',settings:defaults,now,fresh:[],fetcher:fetcher as unknown as typeof fetch});
  expect(fetcher).toHaveBeenCalledTimes(1);expect(result).toMatchObject({selected:2,checked:0,amountUpdated:0,unavailable:1});
  expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({kind:'required_fact_source_checked',detail:expect.objectContaining({state:'unavailable'})}));
 });
});

it('rechecks the original source fields, writes only the exact statutory net value with CAS, and records the hashed plan evidence',async()=>{
 const raw={noticeType:'ContractNotice',noticeNumber:external_id,objectId:'11111111-2222-3333-4444-555555555555',tenderId:reference,organizationName:buyer,orderObject:title,publicationDate:published_at,submittingOffersDate:offer_deadline,cpvCode:'45000000-7',htmlBody:`<p>Ogłoszenie nr 2026/BZP 00000002 z dnia 2026-12-22</p><p>Identyfikator postępowania: ${reference}</p><h2>SEKCJA II – INFORMACJE PODSTAWOWE</h2><h3>2.8.) Zamówienie albo umowa ramowa zostały ujęte w planie postępowań: Tak</h3><h3>2.9.) Numer planu postępowań w BZP: 2026/BZP 00000001/03/P</h3><h3>2.10.) Identyfikator pozycji planu postępowań: 1.1.1 Remont szkoły</h3><h2>SEKCJA III – INFORMACJE DODATKOWE</h2><h2>SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3>4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: Nie</h3><h3>4.1.5.) Wartość zamówienia: 125000,00 PLN</h3><h3>4.1.8.) Możliwe jest składanie ofert częściowych: Nie</h3><h3>4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3><p>8.1.) Termin składania ofert: 2027-01-05 09:00</p>`};
 function q(data:unknown,count?:number){const chain:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ['select','eq','is','in','or','gt','order','update'])chain[k]=vi.fn(()=>chain);chain.limit=vi.fn(async()=>({data,count,error:null}));chain.maybeSingle=vi.fn(async()=>({data,error:null}));return chain;}
 const read=q([row]),history=q([],0),current=q({...row,updated_at:'stamp',value_pln:null,planned_value_pln:null}),edits=q([]),saved=q({id:row.id}),audit={insert:vi.fn(async()=>({error:null}))};
 const db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(history).mockReturnValueOnce(current).mockReturnValueOnce(edits).mockReturnValueOnce(saved).mockReturnValueOnce(audit).mockReturnValueOnce(audit)};
 const fetcher=vi.fn(async()=>Response.json([raw]));
 expect(await recheckRequiredBzpFacts({db:db as unknown as Parameters<typeof recheckRequiredBzpFacts>[0]['db'],workspaceId:'tenant',settings:defaults,now,fresh:[],fetcher:fetcher as unknown as typeof fetch})).toMatchObject({selected:1,checked:1,amountUpdated:1,planReferences:1});
 expect(saved.update).toHaveBeenCalledWith(expect.objectContaining({value_pln:125000,value_basis:'net',value_kind:'official_estimate'}));expect(saved.eq).toHaveBeenCalledWith('updated_at','stamp');expect(saved.is).toHaveBeenCalledWith('value_pln',null);
 expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({kind:'required_fact_source_checked',detail:expect.objectContaining({state:'matched',source_sha256:expect.stringMatching(/^[a-f0-9]{64}$/),original_plan_reference:notice.official_plan_reference})}));
 expect(fetcher).toHaveBeenCalledTimes(1);
});

it('reserves one existing recheck slot for an unresolved original, never a manual or observed location',()=>{
 const geo={...row,id:'geo',status:'new',latitude:null,longitude:null,location_accuracy_km:null,location_review_status:'ambiguous',location_review_source:'tytuł ogłoszenia'};
 const manual={...geo,id:'manual',location_review_source:'ręczna edycja użytkownika'};
 const observed={...geo,id:'observed',status:'observed'};
 expect(selectRequiredBzpRechecks([row,geo,manual,observed],[],defaults,now).map(r=>r.id)).toEqual(['geo','a']);
 expect(selectRequiredBzpRechecks([geo],[{tender_id:'geo',kind:'required_fact_source_checked',detail:{state:'matched',location_reviewed:true},created_at:'2026-12-01T00:00:00Z'}],defaults,now)).toEqual([]);
});

it('recovers the exact original worksite with one CAS, no participation change or buyer-only coordinates',async()=>{
 const geo={...row,title:"Modernizacja boiska przy ul. Horacego w Poznaniu",buyer:"Zarząd Zieleni Miejskiej",status:'new',latitude:null,longitude:null,location_accuracy_km:null,location_review_status:'ambiguous',location_review_source:'tytuł ogłoszenia'};
 const raw={noticeType:'ContractNotice',noticeNumber:external_id,objectId:'11111111-2222-3333-4444-555555555555',tenderId:reference,organizationName:geo.buyer,organizationCity:'Poznań',organizationProvince:'PL30',orderObject:geo.title,publicationDate:published_at,submittingOffersDate:offer_deadline,cpvCode:'45000000-7',htmlBody:`<p>Ogłoszenie nr 2026/BZP 00000002 z dnia 2026-12-22</p><p>Identyfikator postępowania: ${reference}</p><p>4.2.2.) Krótki opis przedmiotu zamówienia: Modernizacja boiska przy ul. Horacego w Poznaniu.</p><p>4.2.6.) Główny kod CPV: 45000000-7</p><p>8.1.) Termin składania ofert: 2027-01-05 09:00</p>`};
 function q(data:unknown,count?:number){const chain:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ['select','eq','is','in','or','gt','order','update'])chain[k]=vi.fn(()=>chain);chain.limit=vi.fn(async()=>({data,count,error:null}));chain.maybeSingle=vi.fn(async()=>({data,error:null}));return chain;}
 const read=q([geo]),history=q([],0),current=q({...geo,updated_at:'stamp',value_pln:null,planned_value_pln:null}),saved=q({id:geo.id}),audit={insert:vi.fn(async()=>({error:null}))};
 const db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(history).mockReturnValueOnce(current).mockReturnValueOnce(saved).mockReturnValueOnce(audit).mockReturnValueOnce(audit)};
 const fetcher=vi.fn(async()=>Response.json([raw]));
 expect(await recheckRequiredBzpFacts({db:db as unknown as Parameters<typeof recheckRequiredBzpFacts>[0]['db'],workspaceId:'tenant',settings:defaults,now,fresh:[],fetcher:fetcher as unknown as typeof fetch})).toMatchObject({selected:1,checked:1,amountUpdated:0,locationUpdated:1});
 expect(saved.update).toHaveBeenCalledWith(expect.objectContaining({work_location:'Poznań',location_review_status:'located',location_accuracy_km:10}));
 expect(saved.update.mock.calls[0][0]).not.toHaveProperty('status');expect(saved.update.mock.calls[0][0]).not.toHaveProperty('value_pln');
 expect(saved.eq).toHaveBeenCalledWith('updated_at','stamp');expect(saved.is).toHaveBeenCalledWith('latitude',null);
 expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({kind:'location_enriched',detail:expect.objectContaining({origin:'exact_original_scope_review',source_sha256:expect.stringMatching(/^[a-f0-9]{64}$/)})}));
 expect(fetcher).toHaveBeenCalledTimes(1);
});

it('does not drop the location queue merely because the source amount is already known; prefers plausible nearby name without claiming location',()=>{
 const g={...row,status:'new',latitude:null,longitude:null,location_accuracy_km:null,location_review_status:'ambiguous',location_review_source:'tytuł ogłoszenia'};
 const distant={...g,id:'far',work_location:'Warszawa',offer_deadline:'2027-01-03T08:00:00Z',value_pln:504000};
 const nearby={...g,id:'near',work_location:'Poznań',offer_deadline:'2027-01-09T08:00:00Z',value_pln:125000};
 const complete={...row,id:'complete',planned_value_pln:100000};
 expect(selectRequiredBzpRechecks([complete,distant,nearby],[],defaults,now).map(r=>r.id)).toEqual(['near','far']);
 expect(selectRequiredBzpRechecks([complete],[],defaults,now)).toEqual([]);
});

it('preserves a qualified locality for the existing registry queue instead of treating the old bare name as final',async()=>{
 const geo={...row,title:"Remont publicznej drogi gminnej w Łomnicy",buyer:"Gmina Mysłakowice",status:'new',latitude:null,longitude:null,location_accuracy_km:null,location_review_status:'ambiguous',location_review_source:'tytuł ogłoszenia',value_pln:125000};
 const raw={noticeType:'ContractNotice',noticeNumber:external_id,objectId:'11111111-2222-3333-4444-555555555555',tenderId:reference,organizationName:geo.buyer,organizationCity:'Mysłakowice',organizationProvince:'PL02',orderObject:geo.title,publicationDate:published_at,submittingOffersDate:offer_deadline,cpvCode:'45000000-7',htmlBody:`<p>Ogłoszenie nr 2026/BZP 00000002 z dnia 2026-12-22</p><p>Identyfikator postępowania: ${reference}</p><p>4.2.2.) Krótki opis przedmiotu zamówienia: Remont drogi gminnej w miejscowości Łomnica (gmina Mysłakowice).</p><p>4.2.6.) Główny kod CPV: 45000000-7</p><p>8.1.) Termin składania ofert: 2027-01-05 09:00</p>`};
 function q(data:unknown,count?:number){const chain:Record<string,ReturnType<typeof vi.fn>>={};for(const k of ['select','eq','is','in','or','gt','order','update'])chain[k]=vi.fn(()=>chain);chain.limit=vi.fn(async()=>({data,count,error:null}));chain.maybeSingle=vi.fn(async()=>({data,error:null}));return chain;}
 const read=q([geo]),history=q([],0),current=q({...geo,updated_at:'stamp',planned_value_pln:null}),saved=q({id:geo.id}),audit={insert:vi.fn(async()=>({error:null}))};
 const db={from:vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(history).mockReturnValueOnce(current).mockReturnValueOnce(saved).mockReturnValueOnce(audit).mockReturnValueOnce(audit)};
 const fetcher=vi.fn(async()=>Response.json([raw]));
 expect(await recheckRequiredBzpFacts({db:db as unknown as Parameters<typeof recheckRequiredBzpFacts>[0]['db'],workspaceId:'tenant',settings:defaults,now,fresh:[],fetcher:fetcher as unknown as typeof fetch})).toMatchObject({selected:1,checked:1,amountUpdated:0,locationUpdated:1});
 expect(read.or).toHaveBeenCalledWith(expect.stringContaining('location_review_status.in.'));
 expect(saved.update).toHaveBeenCalledWith(expect.objectContaining({work_location:'Łomnica, gmina Mysłakowice, woj. dolnośląskie',location_review_status:'pending',location_review_attempts:0,latitude:null,longitude:null}));
 expect(saved.update.mock.calls[0][0]).not.toHaveProperty('value_pln');expect(fetcher).toHaveBeenCalledTimes(1);
});
