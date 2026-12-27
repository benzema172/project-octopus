import {expect,test} from 'vitest';
import {addContractMonths,appendRenewalRecord,readRenewalBook,renewalViews,renewalPriority,withdrawRenewalRecord,type RenewalContext,type RenewalValue} from '../lib/tenders/contract-renewal';
import {appendLotRecord,readLotBook,type LotValue} from '../lib/tenders/market-lots';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'),w=id(1),actor=id(99),source='https://platformazakupowa.pl/transakcja/123456',ref='ZP.TEST/26',signed='2026-01-31',published='2026-02-01T00:00:00Z',now='2026-12-27T04:00:00Z',recurrence='Okresowe przeglądy instalacji wentylacyjnej';
const ctx:RenewalContext={c:{id:w,reference:ref,external_id:null,source_url:source,procedure_url:source,published_at:'2026-01-01T10:00:00Z',offer_deadline:'2026-01-10T10:00:00Z',source_revision_published_at:null,revision_key:null,title:'Okresowe przeglądy instalacji wentylacyjnej',buyer:'Gmina',source:'bzp',updated_at:now,original_cpv_codes:['50730000'],work_location:'Łekno',latitude:52.839,longitude:17.3,location_accuracy_km:1,location_review_status:'located',location_review_source:'GUGiK',worksite_set:null,lotBook:null,book:null},docs:[],docsComplete:true,eventsComplete:true,cancelled:false,wholeVerified:true,sourceChanges:[]};
const base:RenewalValue={scope:'whole',scopeLabel:'Całe zamówienie',contractRef:'U/1/2026',signedDate:signed,mode:'fixed',endDate:'2027-01-31',months:null,anchorDate:null,anchorKind:null,recurrence,qualification:null,supersedes:null,evidence:{sourceUrl:source,publishedAt:published,locator:'str. 2',quote:[ref,'Umowa U/1/2026',recurrence,'Data zawarcia umowy: 2026-01-31','Umowa obowiązuje do: 31.01.2027'].join('\n'),documentId:null,documentVersion:null}};
const empty=readRenewalBook(null)!;
const add=(value:RenewalValue,context=ctx,book=empty,n=10)=>appendRenewalRecord(book,{value,confirmed:true},context,id(n),actor,now);
const quote=(q:string)=>({...base,evidence:{...base.evidence,quote:q}});
test('explicit end, precise civil dates, leap years, month end and lead time',()=>{
 expect(addContractMonths('2024-01-31',1)).toBe('2024-02-29');expect(addContractMonths('2025-01-31',1)).toBe('2025-02-28');expect(addContractMonths('2024-02-29',12)).toBe('2025-02-28');expect(addContractMonths('2025-02-28',1)).toBe('2025-03-28');expect(addContractMonths('2025-02-29',1)).toBeNull();expect(addContractMonths('2100-12-31',1)).toBeNull();
 const b=add(base)!;expect(readRenewalBook(JSON.parse(JSON.stringify(b)))).toEqual(b);expect(renewalViews(b,ctx)[0]).toMatchObject({end:'2027-01-31',basis:'explicit',state:'current',places:[{label:'Łekno'}],industries:['hvac']});
 expect(renewalPriority('2027-01-31','2026-12-27',90)).toEqual({days:35,label:'attention'});expect(renewalPriority('2027-01-31','2026-12-27',30).label).toBe('future');expect(renewalPriority('2027-01-31','2027-02-01',90)).toEqual({days:-1,label:'elapsed'});
});
test('calendar duration requires exact anchor and signed evidence; date alone or tender plan never qualifies',()=>{
 const m:RenewalValue={...base,mode:'months',endDate:null,months:1,anchorDate:signed,anchorKind:'signature',evidence:{...base.evidence,quote:base.evidence.quote.replace('Umowa obowiązuje do: 31.01.2027','Okres obowiązywania umowy: 1 miesiąc od dnia zawarcia umowy')}};
 expect(renewalViews(add(m)!,ctx)[0]).toMatchObject({end:'2026-02-28',basis:'calendar'});
 const fromStart={...m,anchorKind:'start' as const,anchorDate:'2026-02-15',evidence:{...m.evidence,quote:m.evidence.quote.replace('od dnia zawarcia umowy','od dnia rozpoczęcia obowiązywania umowy')+'\nUmowa obowiązuje od: 15.02.2026'}};
 expect(renewalViews(add(fromStart)!,ctx)[0].end).toBe('2026-03-15');expect(add({...fromStart,anchorDate:'2026-02-14'})).toBeNull();
 for(const x of [{...m,months:2},{...m,anchorDate:'2026-01-30'},{...m,evidence:{...m.evidence,quote:m.evidence.quote.replace('1 miesiąc','1 miesiąc lub 2 miesiące')}},{...base,signedDate:'2026-01-30'},quote(base.evidence.quote.replace('Data zawarcia umowy','Termin składania ofert')),quote(base.evidence.quote.replace('Data zawarcia umowy','Planowane zawarcie umowy')),quote(base.evidence.quote+'\nProjekt umowy'),quote(base.evidence.quote.replace('31.01.2027','31.01.2027 lub 31.03.2027')),quote(base.evidence.quote.replace('Umowa obowiązuje do','Umowa może obowiązywać do')),quote(base.evidence.quote+'\nPrawo opcji'),quote(base.evidence.quote.replace(ref,'INNA/26'))])expect(add(x as RenewalValue)).toBeNull();
 expect(add({...base,evidence:{...base.evidence,sourceUrl:null as unknown as string}})).toBeNull();
 expect(add(base,{...ctx,wholeVerified:false})).toBeNull();
 expect(add(quote(base.evidence.quote+'\nUmowa obejmuje całość zamówienia'),{...ctx,wholeVerified:false})).not.toBeNull();
});
test('extension and terminated evidence replaces earlier record, no implicit resurrection, documented newer extension only',()=>{
 const b=add(base)!;const qualification='Możliwość przedłużenia do uzgodnienia';
 const uncertain:RenewalValue={...base,mode:'extension_unknown',endDate:null,qualification,supersedes:id(10),evidence:{...base.evidence,publishedAt:'2026-03-01T00:00:00Z',quote:base.evidence.quote+'\n'+qualification}};
 const b2=add(uncertain,ctx,b,11)!;expect(renewalViews(b2,ctx)[0]).toMatchObject({end:null,state:'uncertain'});expect(add({...base,supersedes:id(11)},ctx,b2,12)).toBeNull();
 const ext={...base,endDate:'2027-03-31',supersedes:id(11),evidence:{...base.evidence,publishedAt:'2026-04-01T00:00:00Z',quote:base.evidence.quote.replace('Umowa obowiązuje do: 31.01.2027','Przedłużono umowę do: 31.03.2027')}};
 const b3=add(ext,ctx,b2,12)!;expect(renewalViews(b3,ctx)[0].end).toBe('2027-03-31');
 const terminated:RenewalValue={...base,mode:'terminated',endDate:null,qualification:'Umowę rozwiązano',supersedes:id(12),evidence:{...base.evidence,publishedAt:'2026-06-01T00:00:00Z',quote:base.evidence.quote+'\nUmowę rozwiązano'}};
 const b4=add(terminated,ctx,b3,13)!;expect(renewalViews(b4,ctx)[0].end).toBeNull();
 const w=withdrawRenewalRecord(b4,id(13),'Błędny dowód',id(14),actor,now)!;expect(renewalViews(w,ctx)[0].state).toBe('stale');expect(renewalViews(w,ctx)[0].end).toBeNull();expect(w.records).toHaveLength(4);expect(w.withdrawals).toHaveLength(1);
});
test('document revision / source change / cancellation / unknown geography and lot isolation',()=>{
 const doc={id:id(50),title:'Umowa',version:1,source_url:'https://platformazakupowa.pl/file/123',content_excerpt:base.evidence.quote};
 const v={...base,evidence:{...base.evidence,sourceUrl:doc.source_url,documentId:doc.id,documentVersion:1}},context={...ctx,docs:[doc]};
 const b=add(v,context)!;expect(renewalViews(b,context)[0].state).toBe('current');
 for(const c of [{...context,docs:[doc,{...doc,id:id(51),version:2}]},{...context,docsComplete:false},{...context,eventsComplete:false},{...context,cancelled:true},{...context,sourceChanges:[id(60)]},{...context,c:{...ctx.c,revision_key:'new'}}])expect(renewalViews(b,c)[0].end).toBeNull();
 expect(add(v,ctx)).toBeNull();
 const b2=add(base)!;for(const patch of [{location_review_source:'siedziba zamawiającego'},{latitude:53.4,longitude:18.3},{location_accuracy_km:60},{worksite_set:{bad:true}}])expect(renewalViews(b2,{...ctx,c:{...ctx.c,...patch}})[0].places).toBeNull();
 const definition:LotValue={kind:'lot',part:'Część 1',name:'Przeglądy wentylacji',scope:recurrence,supersedes:null,evidence:{...base.evidence,publishedAt:'2026-01-01T10:00:00Z',quote:ref+' Część 1 Przeglądy wentylacji\n'+recurrence}};
 const lotBook=appendLotRecord(readLotBook(null)!,{value:definition,confirmed:true},ctx.c,[],id(80),actor,now)!;
 const lotCtx={...ctx,c:{...ctx.c,lotBook}},lotV={...base,scope:id(80),scopeLabel:'Część 1',evidence:{...base.evidence,quote:base.evidence.quote+'\nCzęść 1'}};
 expect(add(base,lotCtx)).toBeNull();expect(renewalViews(add(lotV,lotCtx)!,lotCtx)[0].end).toBe('2027-01-31');expect(add({...lotV,evidence:{...lotV.evidence,quote:lotV.evidence.quote+'\nCzęść 2'}},lotCtx)).toBeNull();
});
