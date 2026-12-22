import {describe,it,expect} from "vitest";
import {extractBzpWorksite} from "../lib/tenders/scanner";
import {parseLocalityQuery,parseUugAddress} from "../lib/tenders/geocode";
import type {AddressQuery} from "../lib/tenders/worksite-address";

describe("real-source regression: preserve explicit worksite qualifiers and street abbreviations",()=>{
 it("Wysoka Orlik 2026/BZP 00584042/01, actual source 4.2.2 shortened",()=>{
   const title='Modernizacja kompleksu sportowego "Moje Boisko - Orlik 2012" przy ul. Szkolnej w miejscowości Wysoka.';
   const scope="4.2.2.) Krótki opis przedmiotu zamówienia 1. Przedmiotem zamówienia jest modernizacja kompleksu sportowego. 4. Miejsce realizacji zamówienia: ul. Szkolna 4a w miejscowości Wysoka, na działce nr 167/2, obręb Wysoka. 5. Szczegółowo przedmiot zamówienia jest opisany w Załączniku nr 3 do SWZ. 4.2.6.) Główny kod CPV: 45000000-7";
   const n=extractBzpWorksite(title,scope);
   expect(n.work_location).toBe("Wysoka");
   expect(n.location_review_status).toBe("pending");
   expect(n.address_query).toMatchObject({city:"Wysoka",street:"Szkolna",number:"4A",simcs:expect.arrayContaining(["0967417"]),source:"miejsce wskazane w ogłoszeniu"});
   expect(n.latitude).toBeUndefined();
 });
 it("generic address fragments never become a UUG locality and real field survives other prefixes",()=>{
   for(const prefix of ["ul","al","pl","os","dz","gm","woj","nr","adres"])expect(parseLocalityQuery(prefix)).toBeNull();
   for(const [prefix,name] of [["al.","Niepodległości"],["pl.","Wolności"],["ul.","Długa"]]){
     const n=extractBzpWorksite("Roboty budowlane","Miejsce realizacji zamówienia: "+prefix+" "+name+" 1 w miejscowości Poznań. 4.2.6.) CPV");
     expect(n.work_location).toBe("Poznań");
     expect(n.address_query).toMatchObject({city:"Poznań",street:name,number:"1"});
   }
   expect(extractBzpWorksite("Roboty budowlane","Miejsce realizacji zamówienia: ul. 4.2.6.) CPV").locality_query).toBeUndefined();
 });
 it("ZSE Gniezno actual source school building and street split across two sentences",()=>{
   const n=extractBzpWorksite("2026 Wymiana i modernizacja instalacji elektrycznej w ZSE - etap II","4.2.2.) Krótki opis przedmiotu zamówienia Przedmiotem zamówienia jest wykonanie modernizacji instalacji elektrycznej w Zespole Szkół Ekonomicznych w Gnieźnie. Roboty modernizacyjne dotyczą budynku w Zespole Szkół Ekonomicznych przy ul. Bolesława Chrobrego 23. 4.2.6.) Główny kod CPV: 45310000-3");
   expect(n.address_query).toMatchObject({city:"Gniezno",street:"Bolesława Chrobrego",number:"23",simcs:["0970632"]});
   const office=extractBzpWorksite("Roboty budowlane w Gołańczy","4.2.2.) Krótki opis przedmiotu zamówienia Roboty budowlane w Gołańczy. Pytania przyjmuje siedziba zamawiającego przy ul. Długa 4. 4.2.6.) CPV");
   expect(office.address_query).toBeUndefined();
 });
 it("Złotniki actual comma address and same-sentence administrative qualifier; Słupca cadastral city",()=>{
   const n=extractBzpWorksite("Remont świetlicy osiedlowej w Złotnikach, gmina Suchy Las","4.2.2.) Krótki opis przedmiotu zamówienia Przedmiotem zamówienia jest remont budynku świetlicy osiedlowej położonej przy ul. Żukowa 14, Złotniki, gmina Suchy Las, działka o nr ewid. 119 Złotniki. 4.2.6.) Główny kod CPV: 45000000-7");
   expect(n.address_query).toMatchObject({city:"Złotniki",street:"Żukowa",number:"14",simcs:["0595401"]});
   const slupca=extractBzpWorksite("Budowa centrum przesiadkowego w Słupcy","4.2.2.) Krótki opis przedmiotu zamówienia Budowa centrum przesiadkowego w Słupcy, przy ul. Dworcowej i ul. Kolejowej, na działkach nr ewid. 1586 i 1238/3 (obręb 0001 Miasto Słupca). 4.2.6.) CPV");
   expect(slupca).toMatchObject({location_review_status:"located",work_location:"Słupca"});
 });
 it("Gniezno PRG multiple returned rows: reject fuzzy street and require nationwide exact uniqueness",()=>{
   const query:AddressQuery={city:"Gniezno",street:"Bolesława Chrobrego",number:"23",simcs:["0970632"],source:"opis przedmiotu zamówienia"};
   const exact={city:"Gniezno",street:"Bolesława Chrobrego",number:"23",simc:"0970632",x:"17.6055674598829",y:"52.5318943466649",accuracy:"1",city_accuracy:"1",street_part_accuracy:"1",street_accuracy:"1"};
   const fuzzy={...exact,street:"Bolesława Śmiałego",x:"17.5984581181328",y:"52.5557015731609",accuracy:"0.605263",street_part_accuracy:"0.444444",street_accuracy:"0.444444"};
   const root={type:"address","max results limit":15,"only exact numbers":1,"found objects":15,"returned objects":2,results:{"1":exact,"2":fuzzy}};
   expect(parseUugAddress(root,query)).toMatchObject({latitude:52.5318943466649,longitude:17.6055674598829,location_accuracy_km:0.1});
   // Never filter away an unqualified exact namesake based on a local index.
   expect(parseUugAddress({...root,results:{"1":exact,"2":{...exact,simc:"0970633"}}},query)).toBeNull();
   expect(parseUugAddress({...root,"returned objects":3},query)).toBeNull();
   expect(parseUugAddress({...root,"found objects":16},query)).toBeNull();
   expect(parseUugAddress({...root,"only exact numbers":0},query)).toBeNull();
 });
});
