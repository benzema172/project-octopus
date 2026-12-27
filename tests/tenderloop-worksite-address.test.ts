import {describe,it,expect,vi} from "vitest";
import {extractWorksite} from "../lib/tenders/worksite";
import {parseUugAddress,enrichLocalities} from "../lib/tenders/geocode";
import type {AddressQuery} from "../lib/tenders/worksite-address";
// Official GUGiK UUG PRG response, reduced to documented fields used by
// this parser, fetched 22.12.2026 for actual works address Zamenhofa 142.
const query:AddressQuery={city:"Poznań",street:"Zamenhofa",number:"142",simcs:["0969400"],source:"opis przedmiotu zamówienia"};
const row={city:"Poznań",street:"Ludwika Zamenhofa",number:"142",simc:"0969400",x:"16.9409325",y:"52.38194855",city_accuracy:"1",street_part_accuracy:"1",street_accuracy:"0.55556"};
const fixture={type:"address","only exact numbers":1,"found objects":15,"returned objects":1,results:{"1":row}};
describe("strict actual-worksite address",()=>{
 it("extracts a street/house/city from an official description and supports reverse ordering",()=>{
   const candidate=extractWorksite({title:"Przebudowa i zmiana sposobu użytkowania sali",scope:"Przebudowa budynku szkoły położonej przy ul. Zamenhofa 142 w Poznaniu."});
   expect(candidate.address_query).toMatchObject({...query,simcs:expect.arrayContaining(["0969400"])});
   expect(extractWorksite({title:"Modernizacja budynku w Poznaniu przy ul. Zamenhofa 142"}).address_query).toMatchObject({city:"Poznań",street:"Zamenhofa",number:"142"});
   expect(extractWorksite({title:"Modernizacja budynku przy ul. Zamenhofa 142",officialPlaces:["Poznań"]}).address_query).toMatchObject({city:"Poznań",street:"Zamenhofa",number:"142"});
   const same=extractWorksite({title:"Modernizacja budynku w Poznaniu przy ul. Zamenhofa 142",scope:"Modernizacja budynku przy ul. Ludwika Zamenhofa 142 w Poznaniu."});
   expect(same.address_query).toMatchObject({street:"Ludwika Zamenhofa",number:"142"});
 });
 it("does not use buyer/office/correspondence addresses, house fragments, or multi-site for a single point",()=>{
   expect(extractWorksite({title:"Budowa garażu",scope:"Siedziba zamawiającego, Poznań, ul. Zamenhofa 142. Składanie ofert."}).address_query).toBeUndefined();
   expect(extractWorksite({title:"Modernizacja budynku w Poznaniu przy ul. Zamenhofa 142/2"}).address_query).toBeUndefined();
   expect(extractWorksite({title:"Roboty budowlane",officialPlaces:["Poznań","Bydgoszcz"],scope:"Modernizacja budynku w Poznaniu przy ul. Zamenhofa 142."})).toMatchObject({location_review_status:"multi_site"});
   const multi=extractWorksite({title:"Modernizacja budynku w Poznaniu przy ul. Zamenhofa 142; remont budynku w Poznaniu przy ul. Polnej 2"});
   expect(multi).toMatchObject({location_review_status:"multi_site"});expect(multi.latitude).toBeUndefined();
 });
 it("requires exact national address uniqueness, city SIMC, number and whole street suffix",()=>{
   expect(parseUugAddress(fixture,query)).toMatchObject({work_location:"Poznań, Ludwika Zamenhofa 142",longitude:16.9409325,latitude:52.38194855,location_accuracy_km:0.1});
   for(const changed of [{...fixture,"only exact numbers":2},{...fixture,"returned objects":2},{...fixture,results:{"1":row,"2":row}},{...fixture,"found objects":0},{...fixture,results:{"1":{...row,number:"143"}}},{...fixture,results:{"1":{...row,city:"Poznań",simc:"0969401"}}},{...fixture,results:{"1":{...row,street:"Zamenhofowa"}}},{...fixture,results:{"1":{...row,city_accuracy:"0.8"}}},{...fixture,results:{"1":{...row,street_part_accuracy:"0.5"}}},{...fixture,results:{"1":{...row,x:"354678",y:"567890"}}}])expect(parseUugAddress(changed,query)).toBeNull();
 });
 it("deduplicates addresses and preserves approximate location on outage",async()=>{
   const rows=[{address_query:query,latitude:52.4,longitude:16.9,location_accuracy_km:10},{address_query:query},{address_query:{...query,number:"144"},latitude:52.4,longitude:16.9,location_accuracy_km:10}];
   const net=vi.fn(async(url:URL)=>{expect(url.searchParams.get("address")).toBe("Poznań, Zamenhofa 142");return Response.json(fixture);});
   expect(await enrichLocalities(rows,net as unknown as typeof fetch,1,()=>100,1)).toMatchObject({addressAttempted:1,addressMatched:2,attempted:1});
   expect(rows[0]).toMatchObject({location_accuracy_km:0.1});expect(rows[2].location_accuracy_km).toBe(10);
   const one=[{address_query:query,latitude:52.4,longitude:16.9,location_accuracy_km:10}];
   expect(await enrichLocalities(one,async()=>Response.json({}, {status:429}),5,()=>100,5)).toMatchObject({addressAttempted:1,unavailable:1});
   expect(one[0]).toMatchObject({latitude:52.4,location_accuracy_km:10,address_resolution:"provider_error"});
 });
 it("does not spend address budget for worksite already certainly out of range",async()=>{
   const net=vi.fn(),rows=[{address_query:query,latitude:52.4,longitude:16.9,location_accuracy_km:10}];
   expect(await enrichLocalities(rows,net as unknown as typeof fetch,5,()=>0,5)).toMatchObject({addressAttempted:0});
   expect(net).not.toHaveBeenCalled();
 });
});

it("verifies Polish genitive street names without accepting fuzzy or conflicting identities",()=>{
 const q={city:"Warszawa",street:"Przyczółkowej",number:"109A",simcs:["0918123"],source:"tytuł ogłoszenia"} satisfies AddressQuery;
 const r={city:"Warszawa",street:"ulica Przyczółkowa",number:"109A",simc:"0918123",x:"21.0999273982638",y:"52.1314586462295",city_accuracy:"1",street_accuracy:"0.5",street_part_accuracy:"0.5789",accuracy:"0.714"};
 const f={type:"address","only exact numbers":1,"found objects":15,"returned objects":1,results:{"1":r}};
 expect(parseUugAddress(f,q)).toMatchObject({work_location:"Warszawa, ulica Przyczółkowa 109A",location_accuracy_km:.1});
 for(const change of [{street:"ulica Przyczółkowska"},{street:"ulica Inna"},{simc:"0918122"},{number:"109"},{city_accuracy:"0.8"},{street_part_accuracy:"0"},{street_accuracy:"0"}])expect(parseUugAddress({...f,results:{"1":{...r,...change}}},q)).toBeNull();
 expect(parseUugAddress(f,{...q,simcs:["0918123","0918122"]})).toBeNull();
 expect(parseUugAddress({...f,"returned objects":2,results:{"1":r,"2":{...r,simc:"0918122"}}},q)).toBeNull();
});
