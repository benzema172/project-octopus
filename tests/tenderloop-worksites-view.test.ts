import {describe,it,expect} from "vitest";
import {tenderMapSites,tenderLocation,pointLocation,worksiteSummary,matchesLocation,mapClusterDistance,type WorksitePoint,type TenderCoordinates} from "../components/company/tender-loop-view";
const profile={center_lat:52.803,center_lon:17.205,radius_km:40};
const inside:WorksitePoint={simc:"0000001",label:"Wągrowiec",latitude:52.803,longitude:17.205,accuracy_km:1,registry:"GUGiK UUG",source:"Dokument A"};
const outside:WorksitePoint={simc:"0000002",label:"Poznań",latitude:52.410,longitude:16.9766,accuracy_km:1,registry:"GUGiK UUG",source:"Dokument B"};
const border:WorksitePoint={simc:"0000003",label:"Granica",latitude:53.163,longitude:17.205,accuracy_km:3,registry:"PRNG",source:"Dokument C"};
const caseWith=(points:WorksitePoint[],completeness:"complete"|"partial"="complete",unresolved:string[]=[]):TenderCoordinates&{id:string}=>({id:"case1",latitude:null,longitude:null,worksite_set:{completeness,expected_count:points.length+unresolved.length,points,unresolved}});
describe("multi-worksite TenderLoop rendering and classification",()=>{
 it("clusters nearby tap targets more strongly on phones than on desktop",()=>{expect(mapClusterDistance(340)).toBeGreaterThan(mapClusterDistance(960));expect(mapClusterDistance(340)*340/640).toBeGreaterThanOrEqual(34);});
 it("creates distinct known pins instead of averaging and recomputes mixed ranges after slider changes",()=>{
   const tender=caseWith([inside,outside]);
   expect(tenderMapSites(tender).map(p=>p.key)).toEqual(["case1:0000001","case1:0000002"]);
   expect(tenderMapSites(tender).map(p=>[p.latitude,p.longitude])).toEqual([[inside.latitude,inside.longitude],[outside.latitude,outside.longitude]]);
   expect(tenderLocation(tender,profile).bucket).toBe("mixed");
   expect(tenderLocation({...tender,worksite_range:"mixed"},{...profile,radius_km:100}).bucket).toBe("inside");
   expect(matchesLocation(tender,profile,"multi")).toBe(true);
   expect(matchesLocation(tender,profile,"inside")).toBe(false);
 });
 it("keeps explicitly partial case unknown although its known sites are displayed",()=>{
   const tender=caseWith([inside,outside],"partial",["Miejscowość do ustalenia"]);
   expect(tenderMapSites(tender)).toHaveLength(2);
   expect(worksiteSummary(tender)?.complete).toBe(false);
   expect(tenderLocation(tender,{...profile,radius_km:150}).bucket).toBe("unknown");
   expect(matchesLocation(tender,profile,"partial")).toBe(true);
   expect(matchesLocation(tender,profile,"unknown")).toBe(true);
   expect(matchesLocation(tender,profile,"mixed")).toBe(false);
 });
 it("distinguishes partial linear area from multiple discrete sites",()=>{const t={...caseWith([inside],"partial",["Przebieg całego odcinka"]),location_review_status:"area"};expect(matchesLocation(t,profile,"partial")).toBe(true);expect(matchesLocation(t,profile,"multi")).toBe(false);});
 it("never uses a legacy centroid when an authoritative worksite_set exists but is empty",()=>{
   const t={...caseWith([],"partial"),latitude:52.9,longitude:17.3};
   expect(tenderMapSites(t)).toEqual([]);
   expect(tenderLocation(t,profile).bucket).toBe("unknown");
 });
 it("preserves uncertainty around boundary and deduplicates SIMC",()=>{
   expect(pointLocation({...border,location_accuracy_km:border.accuracy_km},profile).bucket).toBe("borderline");
   expect(tenderLocation(caseWith([inside,border]),profile).bucket).toBe("borderline");
   const dup=caseWith([inside,inside]);expect(tenderMapSites(dup)).toHaveLength(1);
   expect(tenderLocation(dup,profile).bucket).toBe("unknown");
 });
 it("preserves legacy single-location behavior and null worksite_set",()=>{
   const t={id:"legacy",latitude:52.803,longitude:17.205,work_location:"Wągrowiec",location_review_source:"GUGiK UUG",worksite_set:null};
   expect(tenderLocation(t,profile).bucket).toBe("inside");
   expect(tenderMapSites(t).map(p=>p.key)).toEqual(["legacy:legacy"]);expect(tenderMapSites(t)[0].registry).toBe("GUGiK UUG");
   expect(matchesLocation(t,profile,"multi")).toBe(false);
 });
});
