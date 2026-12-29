import {describe,expect,it} from 'vitest';
import {bzpRecord,fetchTenderFeeds} from '../lib/tenders/scanner';
import {officialBzpPlatformLink} from '../lib/tenders/bzp-platform-procedure';
import {matchesOpeningCase} from '../lib/tenders/market-observation';

// Exact visible field wording from official 2026/BZP 00562767/01 (Wysoka).
// Official API response SHA256 b885a221d606f98568a5c971f5c09794ac3390f96ae4de86e540a0c0ae21d629.
const portal='https://platformazakupowa.pl/transakcja/1368117';
const ref='ocds-148610-232729f6-e399-4e44-aaf5-20aa40b8c89b';
const generic='https://ezamowienia.gov.pl/mp-client/search/list/'+ref;
const iii='<h2>SEKCJA III – UDOSTĘPNIANIE DOKUMENTÓW ZAMÓWIENIA I KOMUNIKACJA</h2>';
const viii='<h2>SEKCJA VIII – PROCEDURA</h2>';
const first=`${iii}<h3 class="mb-0">3.1.) Adres strony internetowej prowadzonego postępowania</h3>${portal}<h3 class="mb-0">3.2.) Zamawiający zastrzega dostęp do dokumentów zamówienia: Nie</h3>`;
const second=`${viii}<h3>8.1.) Termin składania ofert: 2026-12-11 10:00</h3><h3 class="mb-0">8.2.) Miejsce składania ofert: <span class="normal">Ofertę wraz z wymaganymi dokumentami należy umieścić na platformazakupowa.pl pod adresem: ${portal} na stronie internetowej prowadzonego postępowania</span></h3><h3 class="mb-0">8.3.) Termin otwarcia ofert: 2026-12-11 10:15</h3>`;
const row=(htmlBody:string,extra={})=>({noticeType:'ContractNotice',noticeNumber:'2026/BZP 00562767/01',objectId:'08df4bc2-a819-f223-9ef4-5c0001e7ffce',tenderId:ref,orderObject:'Budowa boiska do piłki nożnej, budynku szatni oraz niezbędnej infrastruktury technicznej z zagospodarowaniem przyległego terenu w gminie Wysoka – poprawa warunków rozwoju fizycznego mieszkańców.',organizationName:'Gmina Wysoka',organizationCity:'Wysoka',publicationDate:'2026-11-26T13:39:12.580266Z',submittingOffersDate:'2026-12-29T09:00:00Z',htmlBody,...extra});

describe('Original BZP verified Open Nexus procedure',()=>{
 it('retains the independent stable OCDS recovery identity and recognizes the actual card',()=>{
  const n=bzpRecord(row(first+second),'ContractNotice')!;
  expect(n).toMatchObject({reference:ref,procedure_url:generic,official_platform_procedure_url:portal});
  expect(officialBzpPlatformLink(n)).toBe(portal);
  expect(officialBzpPlatformLink({...n,is_update:true})).toBeUndefined();
  expect(officialBzpPlatformLink({...n,source:'ted'})).toBeUndefined();
  expect(matchesOpeningCase({reference:'ZP.271.26.2026',procedureUrl:portal},{reference:n.reference,procedure_url:n.official_platform_procedure_url,source_url:n.source_url})).toBe(true);
 });
 it('fails closed on missing/conflicting fields, hidden markup and malformed URLs',()=>{
  for(const body of [first,second,first+second.replace(portal,portal+'0'),first+second.replace(portal,portal+'?private=x'),first.replace(portal,'https://platformazakupowa.pl.evil.test/transakcja/1368117')+second,first+second.replace(portal,portal+' https://platformazakupowa.pl/transakcja/7'),`<template>${first}</template>`+second,first+first+second]){
   const n=bzpRecord(row(body),'ContractNotice')!;expect(n).toMatchObject({procedure_url:generic});expect(n).not.toHaveProperty('official_platform_procedure_url');
  }
 });
 it('discards divergent portal URLs on duplicate original snapshots while retaining the record',async()=>{
  const a=row(first+second),b=row((first+second).replaceAll(portal,'https://platformazakupowa.pl/transakcja/123456'));
  const fetchImpl=(async(input:URL)=>Response.json(input.searchParams.get('OrderType')==='Works'?[a,b]:[])) as typeof fetch;
  const result=await fetchTenderFeeds({now:new Date('2026-11-27T12:00:00Z'),sources:['bzp'],fetchImpl});
  expect(result.notices).toHaveLength(1);
  expect(result.notices[0]).toMatchObject({reference:ref,procedure_url:generic});
  expect(result.notices[0]).not.toHaveProperty('official_platform_procedure_url');
  expect(result.sources[0]).toMatchObject({status:'partial',message:expect.stringContaining('sprzeczne adresy platformy')});
 });
 it('never promotes an amendment or an arbitrary free-text link',()=>{
  expect(bzpRecord(row(first+second,{noticeNumber:'2026/BZP 00562767/02'}),'ContractNotice')).not.toHaveProperty('official_platform_procedure_url');
  expect(bzpRecord(row('<p>Dokumentacja: '+portal+'</p>'),'ContractNotice')).not.toHaveProperty('official_platform_procedure_url');
 });
});
