import {describe,it,expect} from "vitest";
import {offlineMapPaths,localMapIncludes,BASEMAP_COUNTS,offlinePoint} from "../lib/tenders/basemap";
import {fitRadiusView,panMapView,radiusPoint,mapProjection,MAP_WIDTH,MAP_HEIGHT} from "../lib/tenders/radius-map";
const center={lat:52.803011,lon:17.204861};
describe("Bundled official 2026 TenderLoop offline basemap",()=>{
 it("bundles true nonempty GUGiK regional layers, including all 150 km directions",()=>{
   expect(BASEMAP_COUNTS.provinces).toBeGreaterThanOrEqual(16);
   expect(BASEMAP_COUNTS.counties).toBeGreaterThan(150);
   expect(BASEMAP_COUNTS.roads).toBeGreaterThan(1000);
   expect(BASEMAP_COUNTS.rivers).toBeGreaterThan(100);
   expect(BASEMAP_COUNTS.lakes).toBeGreaterThan(100);
   expect(BASEMAP_COUNTS.places).toBeGreaterThan(200);
   for(let bearing=0;bearing<360;bearing+=10){const p=radiusPoint(center.lat,center.lon,150,bearing);expect(localMapIncludes(p.lat,p.lon)).toBe(true)}
 });
 it("renders real county, road, water paths and Wągrowiec labels at a local scale",()=>{
   const p=offlineMapPaths(fitRadiusView(center.lat,center.lon,40));
   for(const layer of [p.provinces,p.counties,p.majorRoads,p.roads,p.rivers,p.lakes]){expect(layer.length).toBeGreaterThan(10);expect(layer).toMatch(/^M/);expect(layer).not.toContain("NaN")}
   expect(p.labels.some(label=>label.name==="Wągrowiec")).toBe(true);
   expect(offlineMapPaths(fitRadiusView(center.lat,center.lon,150)).labels.some(label=>label.name==="Wągrowiec")).toBe(true);
 });
 it("projects the data on the same transform as interactive markers",()=>{
   const view=fitRadiusView(center.lat,center.lon,40),moved=panMapView(view,50,-25);
   expect(offlinePoint(center.lat,center.lon,view)).toEqual(mapProjection(center,view));
   const p=offlinePoint(center.lat,center.lon,moved);
   expect(p.x).toBeCloseTo(MAP_WIDTH/2+50,8);expect(p.y).toBeCloseTo(MAP_HEIGHT/2-25,8);
 });
 it("does not fabricate streets or paint regional data when zoomed on another continent",()=>{
   const p=offlineMapPaths({lat:30,lon:110,zoom:10});
   expect(p.provinces).toBe("");expect(p.roads).toBe("");expect(p.rivers).toBe("");expect(p.labels).toEqual([]);expect(p.insideLocal).toBe(false);
 });
});
