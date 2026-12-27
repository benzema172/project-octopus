import {describe,it,expect} from "vitest";
import {MAP_HEIGHT,MAP_WIDTH,MIN_MAP_ZOOM,MAX_MAP_ZOOM,fitRadiusView,fitMapLocations,mapProjection,panMapView,zoomMapView,radiusMap} from "../lib/tenders/radius-map";
import {mapDeadline,valueInfo} from "../components/company/tender-map-info";
const center={lat:52.803011,lon:17.204861};
describe("interactive TenderLoop map",()=>{
 it("keeps the fixed true search origin while panning the view",()=>{
   const base=fitRadiusView(center.lat,center.lon,40),moved=panMapView(base,65,-35);
   const p=mapProjection(center,moved);expect(p.x).toBeCloseTo(MAP_WIDTH/2+65,8);expect(p.y).toBeCloseTo(MAP_HEIGHT/2-35,8);
   expect(radiusMap(center.lat,center.lon,40,moved)!.origin).toEqual(p);
 });
 it("zooms around the actual mouse pointer, with hard zoom bounds",()=>{
   const view=fitRadiusView(center.lat,center.lon,40),point={lat:center.lat+.05,lon:center.lon+.06};
   const anchor=mapProjection(point,view),zoomed=zoomMapView(view,view.zoom+1,anchor);
   expect(mapProjection(point,zoomed).x).toBeCloseTo(anchor.x,8);
   expect(mapProjection(point,zoomed).y).toBeCloseTo(anchor.y,8);
   expect(zoomMapView(view,99).zoom).toBe(MAX_MAP_ZOOM);expect(zoomMapView(view,-9).zoom).toBe(MIN_MAP_ZOOM);
 });
 it("fits distant known points and still preserves the profile circle",()=>{
   const other={lat:52.2297,lon:21.0122};
   const view=fitMapLocations(center.lat,center.lon,40,[other]);
   for(const p of [center,other]){const v=mapProjection(p,view);expect(v.x).toBeGreaterThan(0);expect(v.x).toBeLessThan(MAP_WIDTH);expect(v.y).toBeGreaterThan(0);expect(v.y).toBeLessThan(MAP_HEIGHT)}
   expect(radiusMap(center.lat,center.lon,40,view)!.tiles.length).toBeLessThanOrEqual(12);
 });
 it("wraps longitude and never returns off-earth coordinates or tile URLs",()=>{
  const base={lat:0,lon:179.9,zoom:8};const marker=mapProjection({lat:0,lon:-179.9},base);
  expect(marker.x-MAP_WIDTH/2).toBeLessThan(40);
  const moved=panMapView(base,-2000,0);expect(moved.lon).toBeGreaterThanOrEqual(-180);expect(moved.lon).toBeLessThan(180);
  const model=radiusMap(0,179.9,40,moved)!;
  for(const tile of model.tiles){const parts=tile.url.split("/");expect(Number(parts.at(-2))).toBeLessThan(2**model.zoom);}
 });
 it("shows unknown monetary value without inventing from numeric or status evidence",()=>{
  expect(valueInfo({}).label).toBe("Wartość nieznana");
  expect(valueInfo({value_pln:1000,value_tier:null}).tier).toBeNull();
  expect(valueInfo({value_pln:null,value_tier:"$$$"}).tier).toBeNull();
  const result=valueInfo({value_pln:"1230000",value_tier:"$$",value_basis:"gross"});expect(result.label).toBe("$$");expect(result.amount).toContain("brutto");
  const plan=valueInfo({value_pln:null,planned_value_pln:180000,planned_value_tier:"$"});expect(plan.marker).toBe("~$");expect(plan.amount).toContain("nie budżet ani oferta");expect(valueInfo({value_pln:1200000,value_tier:"$$",value_basis:"net",planned_value_pln:180000,planned_value_tier:"$"}).marker).toBe("$$");expect(valueInfo({planned_value_pln:180000}).marker).toBeNull();
 });
 it("shows Warsaw dates, relative deadlines and no fake date",()=>{
   const now=Date.parse("2026-12-22T12:00:00Z");
   const result=mapDeadline({offer_deadline:"2026-12-24T11:00:00Z"},now);
   expect(result.date).toContain("12:00");expect(result.label).toContain("2 dni");
   expect(mapDeadline({offer_deadline:null},now).date).toBe("Nieustalony");
 });
});

 it("shows source-matched plan candidates as provisional only, never overriding a stored amount",()=>{
  const candidate={candidate_plan_pln:4303103.77,candidate_plan_tier:"$$$" as const};
  expect(valueInfo(candidate)).toMatchObject({marker:"~$$$",planned:true,label:"~$$$ · plan do sprawdzenia"});
  expect(valueInfo({...candidate,value_pln:100000,value_basis:"net",value_tier:"$"})).toMatchObject({marker:"$",planned:false});
  expect(valueInfo({...candidate,planned_value_pln:300000,planned_value_tier:"$"})).toMatchObject({marker:"~$",label:"~$ · plan"});
 });
