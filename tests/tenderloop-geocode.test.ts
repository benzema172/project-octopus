import {describe,expect,it,vi} from "vitest";
import {enrichLocalities,parseLocalityQuery,parseUugLocality} from "../lib/tenders/geocode";
import {fetchTenderFeeds} from "../lib/tenders/scanner";
import {distanceKm,defaults} from "../lib/tenders/policy";
import {matchesTenderIndustry} from "../lib/tenders/industries";

// Actual public GUGiK UUG response for Łekno (srid=4326, accuracy=1),
// reduced to the fields used by the parser, verified 22 December 2026.
const lekno={type:"city","found objects":2,results:{
  "1":{city:"Łekno",simc:"0531909",voivodeship:"wielkopolskie",county:"wągrowiecki",commune:"Wągrowiec",x:"17.309245570259",y:"52.8432653953237",accuracy:"1"},
  "2":{city:"Łekno",simc:"0302451",voivodeship:"zachodniopomorskie",county:"koszaliński",commune:"Będzino",x:"16.0222559612386",y:"54.2189909884687",accuracy:"1"},
}};
describe("official locality geocoding",()=>{
  it("uses bounded geocoder budget for plausible local evidence first",async()=>{
    const rows=[{locality_query:"Pruszków"},{locality_query:"Warszawa"},{locality_query:"Łekno, powiat wągrowiecki"}];
    const stub=vi.fn(async(input:URL)=>{expect(input.searchParams.get("address")).toBe("Łekno");return Response.json(lekno);});
    expect(await enrichLocalities(rows,stub as unknown as typeof fetch,1,n=>n.locality_query.startsWith("Łekno")?100:10)).toMatchObject({attempted:1,matched:1,deferred:2});
    for(const row of rows.slice(0,2))expect(row).toMatchObject({location_lookup_deferred:true});
    expect(rows[2]).toMatchObject({locality_attempted:true,location_lookup_deferred:false});
  });
  it("does not choose a nearest namesake or incomplete results",()=>{
    expect(parseUugLocality(lekno,parseLocalityQuery("Łekno")!)).toBeNull();
    expect(parseUugLocality({...lekno,"found objects":3},parseLocalityQuery("Łekno, powiat wągrowiecki")!)).toBeNull();
    expect(parseUugLocality(lekno,parseLocalityQuery("Łekno, powiat wągrowiecki")!)).toMatchObject({latitude:52.8432653953237,longitude:17.309245570259,location_accuracy_km:5});
    expect(parseLocalityQuery("Łekno, Poznań")).toBeNull();
    expect(parseLocalityQuery("https://example.test")).toBeNull();
  });
  it("bounds and deduplicates reads and does not resolve an amendment or buyer-only title",async()=>{
    const rows=[{locality_query:"Łekno, powiat wągrowiecki"},{locality_query:"Łekno, powiat wągrowiecki"},{locality_query:"Łekno",is_update:true},{work_location:"Poznań"}];
    const stub=vi.fn(async(input:URL,init:RequestInit)=>{
      expect(input.hostname).toBe("services.gugik.gov.pl");
      expect(input.searchParams.get("srid")).toBe("4326");
      expect(init.redirect).toBe("error");
      return Response.json(lekno);
    });
    expect(await enrichLocalities(rows,stub as unknown as typeof fetch)).toMatchObject({attempted:1,matched:2,deferred:0});
    expect(rows[0]).toMatchObject({location_registry:"GUGiK UUG / TERYT"});
    expect(rows[2]).not.toHaveProperty("latitude");
    expect(rows[3]).not.toHaveProperty("latitude");
  });
  it("retains unknowns on errors and refuses projected CRS",async()=>{
    const rows=[{locality_query:"Łekno, powiat wągrowiecki"}];
    expect(await enrichLocalities(rows,async()=>Response.json({}, {status:429}))).toMatchObject({unavailable:1,matched:0});
    expect(rows[0]).not.toHaveProperty("latitude");
    expect(parseUugLocality({...lekno,results:{...lekno.results,"1":{...lekno.results["1"],x:"386161",y:"554417"}}},parseLocalityQuery("Łekno, powiat wągrowiecki")!)).toBeNull();
  });
  it("retains a Poznań worksite for a wider profile and resolves explicit Łekno independently of buyer",async()=>{
    const names=["Miejsce realizacji zamówienia: miasto Poznań.","Miejsce wykonania zamówienia: Łekno, powiat wągrowiecki.","1.4.2.) Miejscowość: Poznań."];
    const titles=["Budowa wodociągu","Budowa wodociągu","Ekspertyza konstrukcji wiaduktu"];
    const feed=async(url:URL)=>Response.json(url.searchParams.get("OrderType")==="Works"?names.map((htmlBody,i)=>({
      noticeType:"ContractNotice",noticeNumber:"2026/BZP 0051234"+i+"/01",orderObject:titles[i],
      publicationDate:"2026-12-22T08:00:00Z",organizationName:"Zamawiający",organizationCity:"Poznań",
      htmlBody,cpvCode:i===2?"71320000-7":"45231300-8"})):[]);
    const mapped=await fetchTenderFeeds({now:new Date("2026-12-22T10:00:00Z"),sources:["bzp"],fetchImpl:feed as unknown as typeof fetch,geocodeFetchImpl:async()=>Response.json(lekno)});
    expect(mapped.notices).toHaveLength(3);
    const [poznan,local,unknown]=mapped.notices;
    const distance=distanceKm(defaults.center_lat,defaults.center_lon,poznan.latitude!,poznan.longitude!);
    expect(distance-poznan.location_accuracy_km!).toBeGreaterThan(30);
    expect(distance+poznan.location_accuracy_km!).toBeLessThan(60);
    expect(local).toMatchObject({location_review_status:"located",location_registry:expect.stringContaining("GUGiK PRNG")});
    expect(unknown.latitude).toBeUndefined();
    expect(matchesTenderIndustry(unknown,["design"],[])).toBe(true);
    expect(matchesTenderIndustry(unknown,defaults.industries,[])).toBe(false);
  });
});
