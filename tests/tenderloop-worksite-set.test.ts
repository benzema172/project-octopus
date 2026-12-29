import {describe,it,expect} from "vitest";
import {defaults} from "../lib/tenders/policy";
import {extractWorksite} from "../lib/tenders/worksite";
import {extractBzpWorksite} from "../lib/tenders/scanner";
import {makeWorksiteSet,parseWorksiteSet,worksiteRanges,worksiteSetImproves,type WorksitePoint} from "../lib/tenders/worksite-set";
const point=(label:string,simc:string,latitude:number,longitude:number,accuracy_km=5):WorksitePoint=>({label,simc,latitude,longitude,accuracy_km,registry:"GUGiK PRNG 2026-12-22; SIMC "+simc,source:"miejsce wskazane w ogłoszeniu"});
const near=point("A","0000001",52.81,17.2),near2=point("B","0000002",52.75,17.1),far=point("C","0000003",51.7,18.3),edge=point("D","0000004",52.45,17.199);
describe("verified multiple actual worksites",()=>{
 it("extracts two independently confirmed official performance cities, no fake parent point",()=>{
  const result=extractWorksite({title:"Roboty budowlane",officialPlaces:["miasto Gołańcz","miasto Kalisz"]});
  expect(result).toMatchObject({location_review_status:"multi_site",worksite_set:{completeness:"complete",expected_count:2,unresolved:[],points:expect.arrayContaining([expect.objectContaining({label:expect.stringContaining("Gołańcz")}),expect.objectContaining({label:expect.stringContaining("Kalisz")})])}});
  expect(result.latitude).toBeUndefined();expect(result.longitude).toBeUndefined();
  expect(worksiteRanges(result.worksite_set,defaults).worksite_range).toBe("mixed");
 });
 it("does not resolve a homonym, but keeps independently verified point visible",()=>{
  const result=extractWorksite({title:"Roboty budowlane",officialPlaces:["Łekno","miasto Gołańcz"]});
  expect(result.worksite_set).toMatchObject({completeness:"partial",expected_count:2,unresolved:["Łekno"],points:[expect.objectContaining({label:expect.stringContaining("Gołańcz")})]});
  expect(worksiteRanges(result.worksite_set,defaults)).toMatchObject({worksite_range:"unknown",worksite_point_ranges:[expect.objectContaining({range:"inside"})]});
  const old=extractWorksite({title:"Roboty budowlane",storedLocation:"miasto Gołańcz, miasto Kalisz"});
  expect(old.worksite_set?.points).toEqual([]);
 });
 it("does not claim complete set for partial TED fields or a road/area without geometry",()=>{
  const result=extractWorksite({title:"Roboty budowlane",officialPlaces:["miasto Gołańcz","miasto Kalisz"],officialPlacesComplete:false});
  expect(result.worksite_set).toMatchObject({completeness:"partial",expected_count:null,unresolved:["Nie wszystkie części mają wskazaną miejscowość wykonania"]});
  const one=extractWorksite({title:"Roboty budowlane",officialPlaces:["miasto Gołańcz"],officialPlacesComplete:false});
  expect(one).toMatchObject({location_review_status:"multi_site",worksite_set:{completeness:"partial",points:[expect.objectContaining({label:expect.stringContaining("Gołańcz")})]}});
  expect(one.latitude).toBeUndefined();
  const road=extractWorksite({title:"Remont dróg na terenie powiatu wągrowieckiego",officialPlaces:["miasto Gołańcz","miasto Wągrowiec"]});
  expect(road).toMatchObject({location_review_status:"area",worksite_set:{completeness:"partial"}});
  expect(worksiteRanges(road.worksite_set,defaults).worksite_range).toBe("unknown");
  const housing=extractWorksite({title:"Remont zasiedlonych lokali mieszkalnych w zakresie likwidacji źródeł ciepła",scope:"Zakres robót w poszczególnych lokalach obejmuje demontaż."});
  expect(housing).toMatchObject({location_review_status:"area",worksite_set:{completeness:"partial",points:[]}});
  expect(housing.latitude).toBeUndefined();
 });
 it("combines independent BZP lot descriptions, handles an unresolved lot",()=>{
  const lot=(text:string)=>"4.2.2.) Krótki opis przedmiotu zamówienia: "+text+". 4.2.6.) Główny kod CPV: 45000000-7. ";
  const base=lot("Budowa garażu w mieście Gołańczy")+lot("Modernizacja hali w mieście Kaliszu");
  expect(extractBzpWorksite("Roboty budowlane",base).worksite_set).toMatchObject({completeness:"complete",expected_count:2});
  const partial=extractBzpWorksite("Roboty budowlane",base+lot("Budowa garażu"));
  expect(partial.worksite_set).toMatchObject({completeness:"partial",points:expect.any(Array),unresolved:["Część 3 – miejsce nieustalone"]});
 });
 it("does not duplicate approximate city points for multiple exact street addresses",()=>{
  const result=extractWorksite({title:"Modernizacja budynku w Poznaniu przy ul. Zamenhofa 142; remont budynku w Poznaniu przy ul. Polnej 2"});
  expect(result.worksite_set).toMatchObject({completeness:"partial",points:[],unresolved:expect.arrayContaining([expect.stringContaining("Zamenhofa 142"),expect.stringContaining("Polnej 2")])});
 });
 it("recalculates complete and partial sets with radius / coordinate uncertainty",()=>{
  expect(worksiteRanges(makeWorksiteSet([near,near2],[],true),defaults).worksite_range).toBe("all_inside");
  expect(worksiteRanges(makeWorksiteSet([far,{...far,simc:"0000005",longitude:18.4}],[],true),defaults).worksite_range).toBe("all_outside");
  expect(worksiteRanges(makeWorksiteSet([near,far],[],true),defaults).worksite_range).toBe("mixed");
  expect(worksiteRanges(makeWorksiteSet([near,edge],[],true),defaults).worksite_range).toBe("borderline");
  expect(worksiteRanges(makeWorksiteSet([near,far],[],false),defaults).worksite_range).toBe("unknown");
 });
 it("rejects malformed or duplicate evidence and never degrades a complete set",()=>{
  const good=makeWorksiteSet([near,near2],[],true)!;
  for(const raw of [{...good,points:[near,near]},{...good,points:[near,{...near2,latitude:999}]},{...good,points:[near,{...near2,registry:"Google"}]},{...good,expected_count:3},{...good,unresolved:["missing"]},{...good,unknownField:"x"}])expect(parseWorksiteSet(raw)).toBeNull();
  const overflow=makeWorksiteSet(Array.from({length:18},(_,i)=>point("Site "+i,String(i+100).padStart(7,"0"),52.7,17.1)),[],true);
  expect(overflow).toMatchObject({completeness:"partial",expected_count:null,unresolved:[expect.stringContaining("limit 16")]});
  expect(overflow?.points.length).toBe(15);
  const partial=makeWorksiteSet([near],["B"],true);
  expect(worksiteSetImproves(partial,good)).toBe(true);
  expect(worksiteSetImproves(good,partial)).toBe(false);
  expect(worksiteSetImproves(partial,makeWorksiteSet([far],["B"],true))).toBe(false);
 });
});

// Source: BZP 2026/BZP 00612273/01 (22.12.2026), official lots 1–5.
// HTML-shaped fixture transcribes the actual labelled locations from the PDF.
const municipalTitle="Kompleksowa termomodernizacja obiektów użyteczności publicznej oraz wymiana źródeł ciepła na OZE na terenie gminy Dębnica Kaszubska";
const municipalLots=[
 ["Motarzyno","1/1",", ul. Kasztanowa 10 w Motarzynie","budynku Środowiskowego Domu Samopomocy w Motarzynie"],
 ["Podole Małe","65",", ul. Długa 1 w Podolu Małym","świetlicy w m. Podole Małe"],
 ["Mielno","58","","remizoświetlicy w m. Mielno"],
 ["Starnice","1/48","","obiektu w m. Starnice"],
 ["Gogolewo","5/34",", ul. Strażacka 10 w Gogolewie","obiektu w m. Gogolewo"],
] as const;
const labelledLot=(locality:string,parcel:string,address:string,description:string,commune="Dębnica Kaszubska",district=locality)=>
 `<h3>4.2.2.) Krótki opis przedmiotu zamówienia:</h3><p>Termomodernizacja ${description}</p><p>Lokalizacja: miejscowość ${locality}, działka nr ${parcel} obręb ${district}, gmina ${commune}${address}.</p><p>Szczegółowy opis zadania zawiera załącznik do SWZ.</p><h3>4.2.6.) Główny kod CPV: 45453000-7</h3>`;
it("keeps all five actual parcel-locality statements rather than the whole municipal title",()=>{
 const html="<h3>4.1.8.) Możliwe jest składanie ofert częściowych: Tak</h3><h3>4.1.9.) Liczba części: 5</h3>"+municipalLots.map(x=>labelledLot(x[0],x[1],x[2],x[3])).join("");
 const r=extractBzpWorksite(municipalTitle,html);
 expect(r.location_review_status).toBe("multi_site");
 for(const [name] of municipalLots)expect(r.work_location).toContain(name);
 expect(r.work_location).not.toContain("Kompleksowa termomodernizacja");
 expect(r.latitude).toBeUndefined();expect(r.longitude).toBeUndefined();
 expect(r.worksite_set).toMatchObject({completeness:"complete",expected_count:5,unresolved:[],points:expect.arrayContaining(municipalLots.map(([name])=>expect.objectContaining({label:expect.stringContaining(name),accuracy_km:5,source:expect.stringContaining("jawna lokalizacja działki")})))});
 expect(worksiteRanges(r.worksite_set,{...defaults,radius_km:60}).worksite_range).toBe("all_outside");
});
it("does not collapse a genuine area or approve incomplete/contradictory lot geometry",()=>{
 const counts="<h3>4.1.8.) Możliwe jest składanie ofert częściowych: Tak</h3><h3>4.1.9.) Liczba części: 5</h3>";
 const body=municipalLots.map(x=>labelledLot(x[0],x[1],x[2],x[3])).join("");
 for(const invalid of [
  counts.replace("części: 5","części: 6")+body,
  counts+body.replace("obręb Motarzyno","obręb Mielno"),
  counts+body.replace("gmina Dębnica Kaszubska, ul. Kasztanowa","gmina Wągrowiec, ul. Kasztanowa"),
  counts+body.replace("10 w Motarzynie.","10 w Motarzynie, dodatkowo Mielno."),
  counts+body.replace("10 w Motarzynie.","10 w Warszawie."),
  counts+body.replace("Lokalizacja: miejscowość Gogolewo","Adres zamawiającego: miejscowość Gogolewo"),
  counts+body.replace("Lokalizacja: miejscowość Mielno","<!-- Lokalizacja: miejscowość Mielno -->"),
  counts+body.replace("Szczegółowy opis zadania zawiera załącznik do SWZ.","Lokalizacja: miejscowość Inna, działka nr 1 obręb Inna, gmina Dębnica Kaszubska."),
 ])expect(extractBzpWorksite(municipalTitle,invalid).location_review_status).toBe("area");
 expect(extractBzpWorksite("Budowa sieci i remont obiektów na terenie gminy Dębnica Kaszubska",counts+body).location_review_status).toBe("area");
});
it("local explicitly qualified parcels give separate approximate points; unknown names never get a guessed point",()=>{
 const title="Remont budynków użyteczności publicznej na terenie gminy Wągrowiec";
 const count="<h3>4.1.9.) Liczba części: 2</h3>";
 const local=labelledLot("Łekno","1","","obiektu w Łeknie","Wągrowiec");
 const other=labelledLot("Rąbczyn","2","","budynku w Rąbczynie","Wągrowiec");
 const exact=extractBzpWorksite(title,count+local+other);
 expect(exact).toMatchObject({location_review_status:"multi_site",worksite_set:{completeness:"complete",expected_count:2}});
 expect(exact.latitude).toBeUndefined();
 expect(worksiteRanges(exact.worksite_set,{...defaults,radius_km:60}).worksite_range).toBe("all_inside");
 const unknown=extractBzpWorksite(title,count+local+labelledLot("Nieustalona Osada","2","","budynku","Wągrowiec"));
 expect(unknown).toMatchObject({location_review_status:"multi_site",worksite_set:{completeness:"partial",expected_count:2,unresolved:["Nieustalona Osada, gm. Wągrowiec"]}});
 expect(unknown.worksite_set?.points).toHaveLength(1);
 expect(worksiteRanges(unknown.worksite_set,defaults).worksite_range).toBe("unknown");
});
