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
