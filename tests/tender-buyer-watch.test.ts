import {expect,test} from 'vitest';
import {extractBzpBuyerIdentity,extractTedBuyerIdentity} from '../lib/tenders/buyer-identity';
import {bzpRecord} from '../lib/tenders/scanner';
import {buyerEvidence,buyerAlerts,nextBuyerAction,readBuyerWatchHistory,type BuyerCase,type BuyerSourceEvent} from '../lib/tenders/buyer-watch';
import {organizationCandidates,organizationCandidateKey,appendOrganizationLink} from '../lib/tenders/organization-register';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
// Public BZP 2026/BZP 00576983/01, Section I 1.1, 1.2, 1.4 (official PDF
// https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetNoticePdfById?noticeId=08df5143-99f9-8333-70de-230001fc2b3d).
// Scope/title and dates below are synthetic for test only, never production.
const name='Uniwersytet Kazimierza Wielkiego w Bydgoszczy',regon='340057695',key='REGON:'+regon;
const text=`SEKCJA I - ZAMAWIAJĄCY 1.1.) Rola zamawiającego Postępowanie prowadzone jest samodzielnie przez zamawiającego 1.2.) Nazwa zamawiającego: ${name} 1.4) Krajowy Numer Identyfikacyjny: REGON ${regon} 1.5) Adres zamawiającego SEKCJA II – INFORMACJE PODSTAWOWE`;
const identity=extractBzpBuyerIdentity(text,name)!;
const at='2026-12-27T10:00:00Z',since='2026-12-25T10:00:00Z',pub='2026-12-26T10:00:00Z',external='2026/BZP 00000001/01',url='https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/'+encodeURIComponent(external);
const c:BuyerCase={id:id(1),title:'Budowa kanalizacji sanitarnej',buyer:name,source:'bzp',source_url:url,external_id:external,published_at:pub,updated_at:pub,revision_key:null,source_revision_published_at:null,offer_deadline:'2027-01-05T10:00:00Z',status:'new',original_cpv_codes:['45231300'],work_location:'Łekno',latitude:52.841,longitude:17.309,location_accuracy_km:.1,location_review_status:'located',location_review_source:'GUGiK UUG / PRG',worksite_set:null,book:null};
const e:BuyerSourceEvent={id:id(2),tender_id:c.id,kind:'source_added',actor_id:null,created_at:pub,detail:{source_url:url,notice_external_id:external,notice_published_at:pub,notice_buyer_name:name,notice_title:c.title,original_buyer_identity:identity}};
const proof=buyerEvidence([c],[e],false),follow=nextBuyerAction(readBuyerWatchHistory([])!,proof.groups,{action:'follow',key,radius:40,industries:['sanitary']},[],since)!;
const state=readBuyerWatchHistory([{detail:follow}])!;
test('original BZP section extracts exact REGON only, rejects lookalikes, joint, wrong scope and number',()=>{
 expect(identity).toMatchObject({key,name,basis:'bzp-1.4'});
 for(const t of [text.replace('samodzielnie','wspólnie'),text.replace(regon,'340057696'),text.replace('REGON ','') ,text.replace('1.4)','4.4)'),text.replace('1.5)',`1.4) Krajowy Numer Identyfikacyjny: REGON ${regon} 1.5)`)])expect(extractBzpBuyerIdentity(t,name)).toBeNull();
 expect(extractBzpBuyerIdentity(text,name+' filia')).toBeNull();
 const raw={noticeNumber:external,noticeType:'ContractNotice',orderObject:c.title,organizationName:name,publicationDate:pub,htmlBody:text,cpvCode:'45231300'};
 expect(bzpRecord(raw,'ContractNotice')?.official_buyer_identity).toEqual(identity);expect(bzpRecord({...raw,noticeNumber:external.replace('/01','/02')},'ContractNotice')?.official_buyer_identity).toBeUndefined();
 expect(bzpRecord({...raw,htmlBody:'<!--'+text+'-->'},'ContractNotice')?.official_buyer_identity).toBeUndefined();
});
test('TED registration number must be explicitly labelled, with a single buyer',()=>{
 expect(extractTedBuyerIdentity({'buyer-name':{pol:[name]},'buyer-identifier':['REGON '+regon]},name)?.key).toBe(key);
 expect(extractTedBuyerIdentity({'buyer-name':{pol:[name]},'buyer-identifier':[regon]},name)).toBeNull();
 expect(extractTedBuyerIdentity({'buyer-name':{pol:[name,'other']},'buyer-identifier':['REGON '+regon]},name)).toBeNull();
});
test('only actual post-opt-in original, exact identity and strict industry/local site; acknowledgment and stop',()=>{
 expect(proof.groups).toHaveLength(1);const result=buyerAlerts(state,proof,at);expect(result.alerts).toHaveLength(1);const a=result.alerts[0];expect(a).toMatchObject({key,name,caseId:c.id,eventId:e.id,industries:['sanitary'],basis:'official'});
 expect(nextBuyerAction(state,proof.groups,{action:'ack',key,caseId:c.id,eventId:id(99),publishedAt:pub},result.alerts,at)).toBeNull();
 const ack=nextBuyerAction(state,proof.groups,{action:'ack',key,caseId:c.id,eventId:e.id,publishedAt:pub},result.alerts,at)!;const saved=readBuyerWatchHistory([{detail:follow},{detail:ack}])!;expect(buyerAlerts(saved,proof,at).alerts).toEqual([]);
 const stop=nextBuyerAction(saved,[],{action:'unfollow',key},[],at)!;expect(readBuyerWatchHistory([{detail:follow},{detail:ack},{detail:stop}])?.watches).toEqual([]);
 expect(readBuyerWatchHistory([{detail:follow},{detail:follow}])).toBeNull();
});
test('reject revised, cancelled, duplicate source, ambiguous evidence, unknown/borderline/HQ, out-of-radius and historical',()=>{
 for(const other of [{...c,revision_key:'amended'},{...c,source_revision_published_at:pub},{...c,buyer:name+' filia'},{...c,location_review_status:'pending'},{...c,location_review_source:'siedziba zamawiającego'},{...c,latitude:53.4},{...c,location_accuracy_km:40},{...c,original_cpv_codes:null},{...c,published_at:since},{...c,offer_deadline:since}])expect(buyerAlerts(state,buyerEvidence([other],[e],false),at).alerts).toHaveLength(0);
 for(const events of [[e,{...e,id:id(3)}],[e,{...e,id:id(4),kind:'source_change'}],[e,{...e,id:id(4),kind:'market_award_logged'}],[]])expect(buyerAlerts(state,buyerEvidence([c],events,false),at).alerts).toHaveLength(0);
 const wrong={...state,watches:[{...state.watches[0],industries:['electrical' as const]}]};expect(buyerAlerts(wrong,proof,at).alerts).toHaveLength(0);
 const multi={...c,worksite_set:{completeness:'partial',expected_count:2,points:[{label:'Łekno',latitude:52.841,longitude:17.309,accuracy_km:.1,simc:'0531909',source:'official',registry:'GUGiK UUG'}],unresolved:['other']}};expect(buyerAlerts(state,buyerEvidence([multi],[e],false),at).alerts).toHaveLength(0);
});
test('manual registry can establish exact original identity; conflict suppresses, not a name-only fallback',()=>{
 const candidates=organizationCandidates(c,[],[]).candidates;const book=appendOrganizationLink({schema:1,events:[]},{candidateKey:organizationCandidateKey(candidates[0]),identity:{name,nip:null,regon,sourceUrl:url,sourceDay:'2026-12-26',quote:`${name}; REGON ${regon}`},confirmed:true},candidates,id(10),id(99),at,'2026-12-27')!;
 const noAuto={...e,detail:{source_url:url,notice_external_id:external,notice_published_at:pub}};
 expect(buyerEvidence([c],[noAuto],false).groups).toHaveLength(0);expect(buyerEvidence([{...c,book}],[noAuto],false).groups[0]).toMatchObject({key,basis:'reviewed'});expect(buyerAlerts(state,buyerEvidence([{...c,book}],[noAuto],false),at).alerts).toHaveLength(1);
 expect(buyerEvidence([{...c,book}],[noAuto],true).groups).toHaveLength(0);
});
