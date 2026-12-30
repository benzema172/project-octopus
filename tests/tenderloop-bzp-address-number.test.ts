import {expect,test} from "vitest";
import {extractBzpWorksite} from "../lib/tenders/scanner";
import {parseUugAddress} from "../lib/tenders/geocode";
import type { AddressQuery } from "../lib/tenders/worksite-address";
// Current accepted case 2026/BZP 00618035/01, actual shortened 4.2.2.
// Independent institution's maps and exact GUGiK UUG response confirm the address.
const title="Przebudowa i dostosowanie toalety w bud. C do potrzeb OzN i OSP";
const scope="4.2.2.) Krótki opis przedmiotu zamówienia Przedmiotem zamówienia jest przebudowa i dostosowanie toalety męskiej i damskiej zlokalizowanych na parterze, w zabytkowym budynku C, wpisanym do rejestru zabytków pod nr A311 decyzją z dnia 14 czerwca 1987 r. i zlokalizowanym w Poznaniu przy pl. Wielkopolskim nr 9. Przedmiot zamówienia obejmuje wykonanie robót budowlanych ujętych w przedmiarze robót. 4.2.6.) Główny kod CPV: 45211310-5";
const buyer={name:"Uniwersytet Artystyczny im. Magdaleny Abakanowicz w Poznaniu",city:"Poznań",province:"wielkopolskie"};
test("extracts exact worksite address with optional nr and explicit locative place name",()=>{
 const n=extractBzpWorksite(title,scope,undefined,buyer);
 expect(n.address_query).toMatchObject({city:"Poznań",street:"Wielkopolski",number:"9",simcs:["0969400"]});
});
test("registry must corroborate unique exact street and number",()=>{
 const q={city:"Poznań",street:"Wielkopolski",number:"9",simcs:["0969400"],source:"opis przedmiotu zamówienia"} satisfies AddressQuery;
 const r={city:"Poznań",street:"Wielkopolski",number:"9",simc:"0969400",x:"16.9321538216063",y:"52.4109586903756",accuracy:"1",city_accuracy:"1",street_part_accuracy:"1",street_accuracy:"1"};
 const fuzzy={...r,street:"Wielka",x:"16.936575602319",y:"52.4087533435352",accuracy:"0.583333",street_part_accuracy:"0.333333",street_accuracy:"0.333333"};
 const f={type:"address","max results limit":15,"only exact numbers":1,"found objects":15,"returned objects":2,results:{"1":r,"2":fuzzy}};
 expect(parseUugAddress(f,q)).toMatchObject({work_location:"Poznań, Wielkopolski 9",latitude:52.4109586903756,longitude:16.9321538216063,location_accuracy_km:.1});
 expect(parseUugAddress({...f,results:{"1":{...r,simc:"0969401"},"2":fuzzy}},q)).toBeNull();
 expect(parseUugAddress({...f,results:{"1":r,"2":{...r,simc:"0969401"}}},q)).toBeNull();
});
test("synthetic: number marker does not turn contact or apartment into a verified address",()=>{
 expect(extractBzpWorksite("Roboty budowlane","4.2.2.) Krótki opis przedmiotu zamówienia Budowa obiektu w Poznaniu. Siedziba zamawiającego w Poznaniu przy pl. Testowym nr 9, adres do korespondencji. 4.2.6.) CPV",undefined,buyer).address_query).toBeUndefined();
 expect(extractBzpWorksite("Remont budynku w Poznaniu przy ul. Testowej nr 7/2","",undefined,buyer).address_query).toBeUndefined();
});
test("synthetic: number marker works with an ordinary street and keeps ambiguous street distinct",()=>{
 for(const marker of ["nr","nr.","NR"]){
  const n=extractBzpWorksite("Remont budynku w Poznaniu przy ul. Testowa "+marker+" 27A","",undefined,buyer);
  expect(n.address_query).toMatchObject({city:"Poznań",street:"Testowa",number:"27A"});
 }
 const n=extractBzpWorksite("Remont budynku w Poznaniu przy ul. Testowskim nr 9","",undefined,buyer);
 expect(n.address_query).toMatchObject({street:"Testowskim",number:"9"});
});
