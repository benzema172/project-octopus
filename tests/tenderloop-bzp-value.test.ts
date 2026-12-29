import {expect,test,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {bzpProcedureEstimate,bzpValuePatch} from "../lib/tenders/bzp-value";
import {enrichStoredTenderValues,noticeValuePatch} from "../lib/tenders/tender-value-enrichment";
import {fetchTenderFeeds} from "../lib/tenders/scanner";
const fixtures=[{"noticeType": "ContractNotice", "noticeNumber": "2026/BZP 00609973/01", "objectId": "08df5f54-b65b-6fc0-2a2b-3b0001daad8b", "htmlBody": "<h2 class=\"bg-light p-3 mt-4\">SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3 class=\"mb-0\">4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span class=\"normal\">Nie</span></h3> <h3 class=\"mb-0\">4.1.5.) Wartość zamówienia:            <span class=\"normal\">                3323098,22                    PLN            </span>        </h3> <h3 class=\"mb-0\">4.1.8.) Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie</span></h3><h3 class=\"mb-0\">4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>", "expected": 3323098.22}, {"noticeType": "ContractNotice", "noticeNumber": "2026/BZP 00589014/01", "objectId": "08df569a-7d9d-548a-2a2b-3b00011e6f9b", "htmlBody": "<h2 class=\"bg-light p-3 mt-4\">SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3 class=\"mb-0\">4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span class=\"normal\">Nie</span></h3> <h3 class=\"mb-0\">4.1.5.) Wartość zamówienia:            <span class=\"normal\">                320000,00                    PLN            </span>        </h3> <h3 class=\"mb-0\">4.1.8.) Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie</span></h3><h3 class=\"mb-0\">4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>", "expected": 320000.0}, {"noticeType": "ContractNotice", "noticeNumber": "2026/BZP 00593283/01", "objectId": "08df5783-faa1-9202-2a2b-3b00011e8761", "htmlBody": "<h2 class=\"bg-light p-3 mt-4\">SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3 class=\"mb-0\">4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span class=\"normal\">Nie</span></h3> <h3 class=\"mb-0\">4.1.5.) Wartość zamówienia:            <span class=\"normal\">                2244000,00                    PLN            </span>        </h3> <h3 class=\"mb-0\">4.1.8.) Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie</span></h3><h3 class=\"mb-0\">4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>", "expected": 2244000.0}, {"noticeType": "ContractNotice", "noticeNumber": "2026/BZP 00597422/01", "objectId": "08df5a86-515a-f5d9-2a2b-3b00011ea1f3", "htmlBody": "<h2 class=\"bg-light p-3 mt-4\">SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3 class=\"mb-0\">4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span class=\"normal\">Nie</span></h3> <h3 class=\"mb-0\">4.1.5.) Wartość zamówienia:            <span class=\"normal\">                618433,97                    PLN            </span>        </h3> <h3 class=\"mb-0\">4.1.8.) Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie</span></h3><h3 class=\"mb-0\">4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>", "expected": 618433.97}, {"noticeType": "ContractNotice", "noticeNumber": "2026/BZP 00597749/01", "objectId": "08df5a8f-0d15-5460-2a2b-3b00011ea38b", "htmlBody": "<h2 class=\"bg-light p-3 mt-4\">SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3 class=\"mb-0\">4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span class=\"normal\">Nie</span></h3> <h3 class=\"mb-0\">4.1.5.) Wartość zamówienia:            <span class=\"normal\">                1600208,00                    PLN            </span>        </h3> <h3 class=\"mb-0\">4.1.8.) Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie</span></h3><h3 class=\"mb-0\">4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>", "expected": 1600208.0}, {"noticeType": "ContractNotice", "noticeNumber": "2026/BZP 00599162/01", "objectId": "08df5ab0-58fb-29a3-2a2b-3b0001da6d83", "htmlBody": "<h2 class=\"bg-light p-3 mt-4\">SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3 class=\"mb-0\">4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span class=\"normal\">Nie</span></h3> <h3 class=\"mb-0\">4.1.5.) Wartość zamówienia:            <span class=\"normal\">                1300000,00                    PLN            </span>        </h3> <h3 class=\"mb-0\">4.1.8.) Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie</span></h3><h3 class=\"mb-0\">4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>", "expected": 1300000.0}, {"noticeType": "ContractNotice", "noticeNumber": "2026/BZP 00603816/01", "objectId": "08df5c29-a5b5-232a-2a2b-3b0001da8b1a", "htmlBody": "<h2 class=\"bg-light p-3 mt-4\">SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2><h3 class=\"mb-0\">4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span class=\"normal\">Nie</span></h3> <h3 class=\"mb-0\">4.1.5.) Wartość zamówienia:            <span class=\"normal\">                650927,34                    PLN            </span>        </h3> <h3 class=\"mb-0\">4.1.8.) Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie</span></h3><h3 class=\"mb-0\">4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>", "expected": 650927.34}];
const example=fixtures[0],now=new Date("2026-12-22T23:00:00Z");
const url=(r:typeof example)=>"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/"+r.objectId;
test("all seven real pre-offer BZP original 4.1.5 fields produce exact statutory net PLN",()=>{
 expect(fixtures).toHaveLength(7);
 for(const r of fixtures){
  expect(bzpProcedureEstimate(r)).toBe(r.expected);
  expect(bzpValuePatch(r.expected,r.noticeNumber,url(r),now)).toMatchObject({value_pln:r.expected,value_basis:"net",value_kind:"official_estimate",value_source_url:url(r),value_evidence:expect.stringContaining("art. 28 Pzp")});
 }
});
test("no plan, lot, money in free text or conflicting/malformed/foreign currency field",()=>{
 const value=example.htmlBody.match(/<h3[^>]*>4\.1\.5\.\)[\s\S]*?<\/h3>/)![0];
 expect(bzpProcedureEstimate({...example,noticeType:"TenderResultNotice"})).toBeNull();
 expect(bzpProcedureEstimate({...example,noticeNumber:example.noticeNumber.replace("/01","/02")})).toBeNull();
 for(const h of [example.htmlBody.replace(value,""),example.htmlBody.replace(value,value.replace("PLN","EUR")),example.htmlBody.replace(value,value.replace("PLN","PLN brutto")),example.htmlBody.replace(value,value+value),example.htmlBody.replace(value,"<p>4.1.5.) Wartość zamówienia: 9999,00 PLN</p>"),example.htmlBody.replace("Wartość zamówienia:","Wartość części zamówienia:"),example.htmlBody.replace("Możliwe jest składanie ofert częściowych: <span class=\"normal\">Nie","Możliwe jest składanie ofert częściowych: <span class=\"normal\">Tak"),example.htmlBody.replace("przedmiot odrębnego postępowania: <span class=\"normal\">Nie","przedmiot odrębnego postępowania: <span class=\"normal\">Tak"),example.htmlBody.replace(value,"")+value]){
  expect(bzpProcedureEstimate({...example,htmlBody:h})).toBeNull();
 }
 expect(bzpValuePatch(example.expected,example.noticeNumber,"https://evil.example/notice",now)).toBeNull();
 expect(bzpValuePatch(example.expected,example.noticeNumber,"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/2026%2FBZP%2000000001%2F01",now)).toBeNull();
});
test("ignores hidden value sections across all official BZP extractors",()=>{
 for(const [start,end] of [["<!--","-->"],["<template>","</template>"],["<noscript>","</noscript>"],["<script>",""],["<style>",""]]){
  expect(bzpProcedureEstimate({...example,htmlBody:start+example.htmlBody+end})).toBeNull();
 }
 expect(bzpProcedureEstimate({...example,htmlBody:"<!--"+example.htmlBody+"-->"+example.htmlBody})).toBe(example.expected);
});
test("fresh BZP source wired into scan, and source-keyed enrichment preserves explicit user clearing",async()=>{
 const raw={...example,htmlBody:example.htmlBody+"<h3>8.1.) Termin składania ofert: 2027-01-05 10:00</h3>",submittingOffersDate:"2027-01-05T09:00:00Z",orderObject:"Roboty budowlane",publicationDate:"2026-12-22T08:00:00Z",organizationName:"Zamawiający",cpvCode:"45000000-7"};
 const feed=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(u:URL)=>Response.json(u.searchParams.get("OrderType")==="Works"?[raw]:[])) as unknown as typeof fetch});
 expect(feed.notices[0]).toMatchObject({source:"bzp",external_id:example.noticeNumber,official_value_pln:example.expected});
 const conflictFeed=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(u:URL)=>Response.json(u.searchParams.get("OrderType")==="Works"?[raw,{...raw,htmlBody:raw.htmlBody.replace(/(Wartość zamówienia:[\s\S]*?<span[^>]*>)[\s\S]*?(PLN)/,"$1 99999,00 $2")}]:[])) as unknown as typeof fetch});
 expect(conflictFeed.notices).toHaveLength(1);expect(conflictFeed.notices[0].official_value_pln).toBeUndefined();
 const notice=feed.notices[0];expect(noticeValuePatch(notice,now)).toMatchObject({value_pln:example.expected,value_basis:"net"});
 type Db=Parameters<typeof enrichStoredTenderValues>[0];function query(data:unknown){const result={data,error:null};const q={select:vi.fn(),eq:vi.fn(),is:vi.fn(),in:vi.fn(),update:vi.fn(),insert:vi.fn(),maybeSingle:vi.fn().mockResolvedValue(result),then:vi.fn().mockImplementation(resolve=>resolve(result))};for(const f of [q.select,q.eq,q.is,q.in,q.update,q.insert])f.mockReturnValue(q);return q;}
 const lookup=query([{id:"edited",external_id:notice.external_id,updated_at:"stamp",source_url:notice.source_url,offer_deadline:notice.offer_deadline,source_revision_published_at:null},{id:"fresh",external_id:notice.external_id,updated_at:"stamp",source_url:notice.source_url,offer_deadline:notice.offer_deadline,source_revision_published_at:null},{id:"raced",external_id:notice.external_id,updated_at:"stamp",source_url:notice.source_url,offer_deadline:notice.offer_deadline,source_revision_published_at:null}]);
 const history=query([{tender_id:"edited"}]),update=query({id:"fresh"}),audit=query(null),raced=query(null);
 const from=vi.fn().mockReturnValueOnce(lookup).mockReturnValueOnce(history).mockReturnValueOnce(update).mockReturnValueOnce(audit).mockReturnValueOnce(raced);
 expect(await enrichStoredTenderValues({from} as unknown as Db,"workspace",[notice],now)).toBe(1);
 expect(lookup.eq).toHaveBeenCalledWith("source","bzp");expect(update.eq).toHaveBeenCalledWith("workspace_id","workspace");expect(update.eq).toHaveBeenCalledWith("updated_at","stamp");expect(update.is).toHaveBeenCalledWith("value_pln",null);expect(audit.insert).toHaveBeenCalledWith(expect.objectContaining({kind:"source_value_added",detail:expect.objectContaining({value_source_url:url(example)})}));
 expect(raced.update).toHaveBeenCalled();expect(from).toHaveBeenCalledTimes(5);
 const conflict=vi.fn();
 expect(await enrichStoredTenderValues({from:conflict} as unknown as Db,"workspace",[notice,{...notice,official_value_pln:example.expected+1}],now)).toBe(0);
 expect(conflict).not.toHaveBeenCalled();
});

// Original official PDF 2026/BZP 00583920/01, p.3, section IV.
// HTML-shaped fixture transcribes the published fields, not a live API response.
const szamotuly={...example,noticeNumber:"2026/BZP 00583920/01",objectId:"08df551a-5940-07b1-70de-230001625f49",
 htmlBody:'<h2>SEKCJA IV – PRZEDMIOT ZAMÓWIENIA</h2>'+
 '<h3>4.1.4.) Zamawiający udziela zamówienia w częściach, z których każda stanowi przedmiot odrębnego postępowania: <span>Tak</span></h3>'+
 '<h3>4.1.5.) Łączna wartość poszczególnych części zamówienia: <span>4505747,98 PLN</span></h3>'+
 '<h3>4.1.6.) Wartość zamówienia stanowiącego przedmiot tego postępowania (bez VAT): <span>3949381,76 PLN</span></h3>'+
 '<h3>4.1.8.) Możliwe jest składanie ofert częściowych: <span>Nie</span></h3>'+
 '<h3>4.2. Informacje szczegółowe odnoszące się do przedmiotu zamówienia:</h3>'};
test("Szamotuły original 4.1.6 is the current procedure net value, not its aggregate",()=>{
 expect(bzpProcedureEstimate(szamotuly)).toBe(3949381.76);
});
test("separate BZP procedures reject aggregate-only, partial lots, duplicate or contradictory values",()=>{
 const h=szamotuly.htmlBody,field=h.match(/<h3>4\.1\.6\.\)[\s\S]*?<\/h3>/)![0];
 for(const invalid of [
  h.replace(field,""),h.replace(field,field+field),h.replace("3949381,76 PLN","3949381,76 EUR"),
  h.replace("3949381,76 PLN","4505748,00 PLN"),h.replace("3949381,76 PLN","3949381,76 PLN brutto"),
  h.replace("odrębnego postępowania: <span>Tak","odrębnego postępowania: <span>Nie"),
  h.replace("ofert częściowych: <span>Nie","ofert częściowych: <span>Tak"),
  h.replace(field,"")+"<h3>4.1.6.) Wartość zamówienia stanowiącego przedmiot tego postępowania (bez VAT): 3949381,76 PLN</h3>",
  h.replace(field,"<!--"+field+"-->")
 ])expect(bzpProcedureEstimate({...szamotuly,htmlBody:invalid})).toBeNull();
});
test("scanner propagates 4.1.6 source evidence, rejects conflicting field provenance",async()=>{
 const raw={...szamotuly,orderObject:"Poprawa dostępu do małej infrastruktury publicznej",publicationDate:"2026-12-22T08:00:00Z",organizationName:"Gmina Szamotuły",cpvCode:"45000000-7"};
 const feed=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(u:URL)=>Response.json(u.searchParams.get("OrderType")==="Works"?[raw]:[])) as unknown as typeof fetch});
 const n=feed.notices[0];
 expect(n).toMatchObject({official_value_pln:3949381.76,official_bzp_value_field:"4.1.6"});
 expect(noticeValuePatch(n,now)).toMatchObject({value_pln:3949381.76,value_basis:"net",value_kind:"official_estimate",value_evidence:expect.stringContaining("4.1.6 Wartość zamówienia stanowiącego przedmiot tego postępowania (bez VAT)")});
 const ordinary={...raw,htmlBody:example.htmlBody.replace("3323098,22","3949381,76")};
 const conflict=await fetchTenderFeeds({now,sources:["bzp"],fetchImpl:(async(u:URL)=>Response.json(u.searchParams.get("OrderType")==="Works"?[raw,ordinary]:[])) as unknown as typeof fetch});
 expect(conflict.notices[0].official_value_pln).toBeUndefined();
 expect(conflict.notices[0].official_bzp_value_field).toBeUndefined();
 const from=vi.fn();
 expect(await enrichStoredTenderValues({from} as unknown as Parameters<typeof enrichStoredTenderValues>[0],"workspace",[n,{...n,official_bzp_value_field:"4.1.5"}],now)).toBe(0);
 expect(from).not.toHaveBeenCalled();
});

test("does not refill a current Szamotuły case from an older original with a different offer deadline",async()=>{
 const originalDue="2026-12-23T09:00:00Z",currentDue="2026-12-29T09:00:00Z";
 const n={source:"bzp",external_id:szamotuly.noticeNumber,source_url:url(szamotuly),official_value_pln:3949381.76,official_bzp_value_field:"4.1.6" as const,offer_deadline:originalDue,historical_offer_deadline:originalDue};
 const row={id:"szamotuly",external_id:n.external_id,source_url:n.source_url,updated_at:"stamp",source_revision_published_at:null,offer_deadline:currentDue};
 const q=(data:unknown)=>{const result={data,error:null};const chain={select:vi.fn(),eq:vi.fn(),is:vi.fn(),in:vi.fn(),update:vi.fn(),insert:vi.fn(),maybeSingle:vi.fn().mockResolvedValue(result),then:vi.fn().mockImplementation(resolve=>resolve(result))};for(const f of [chain.select,chain.eq,chain.is,chain.in,chain.update,chain.insert])f.mockReturnValue(chain);return chain;};
 const lookup=q([row]),history=q([]),update=q({id:row.id}),audit=q(null);
 const from=vi.fn().mockReturnValueOnce(lookup).mockReturnValueOnce(history).mockReturnValueOnce(update).mockReturnValueOnce(audit);
 expect(await enrichStoredTenderValues({from} as unknown as Parameters<typeof enrichStoredTenderValues>[0],"workspace",[n],now)).toBe(0);
 expect(update.update).not.toHaveBeenCalled();expect(audit.insert).not.toHaveBeenCalled();
 for(const retained of [{...row,offer_deadline:originalDue,source_revision_published_at:"2026-12-10T07:06:00Z"},{...row,offer_deadline:originalDue,source_url:url(example)}]){
  const update=q({id:row.id});const from=vi.fn().mockReturnValueOnce(q([retained])).mockReturnValueOnce(q([])).mockReturnValueOnce(update);
  expect(await enrichStoredTenderValues({from} as unknown as Parameters<typeof enrichStoredTenderValues>[0],"workspace",[n],now)).toBe(0);
  expect(update.update).not.toHaveBeenCalled();
 }
 for(const changed of [{...n,offer_deadline:currentDue},{...n,historical_offer_deadline:undefined}]){
  const from=vi.fn().mockReturnValueOnce(q([{...row,offer_deadline:originalDue}])).mockReturnValueOnce(q([]));
  expect(await enrichStoredTenderValues({from} as unknown as Parameters<typeof enrichStoredTenderValues>[0],"workspace",[changed],now)).toBe(0);
 }
 const fromRevision=vi.fn();
 expect(await enrichStoredTenderValues({from:fromRevision} as unknown as Parameters<typeof enrichStoredTenderValues>[0],"workspace",[n,{...n,external_id:"2026/BZP 00588560/01",is_update:true,prior_external_id:n.external_id}],now)).toBe(0);
 expect(fromRevision).not.toHaveBeenCalled();
 const accepted=q({id:row.id}),good=vi.fn().mockReturnValueOnce(q([{...row,offer_deadline:originalDue}])).mockReturnValueOnce(q([])).mockReturnValueOnce(accepted).mockReturnValueOnce(q(null));
 expect(await enrichStoredTenderValues({from:good} as unknown as Parameters<typeof enrichStoredTenderValues>[0],"workspace",[n],now)).toBe(1);
 expect(accepted.is).toHaveBeenCalledWith("source_revision_published_at",null);
 expect(accepted.eq).toHaveBeenCalledWith("source_url",n.source_url);
});
