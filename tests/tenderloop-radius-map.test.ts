import {describe,it,expect} from "vitest";
import {MAP_HEIGHT,MAP_WIDTH,radiusMap,radiusPoint} from "../lib/tenders/radius-map";
import {defaults,distanceKm,MAX_RADIUS_KM} from "../lib/tenders/policy";
describe("TenderLoop range slider and geographic circle",()=>{
  it("uses the chosen user limit",()=>{
    expect(MAX_RADIUS_KM).toBe(150);
    expect(radiusMap(defaults.center_lat,defaults.center_lon,151)).toBeNull();
    expect(radiusMap(defaults.center_lat,defaults.center_lon,0)).toBeNull();
    expect(radiusMap(NaN,17,40)).toBeNull();
  });
  it.each([1,40,60,150])("renders a fitted %s km actual distance ring with bounded visible tiles",radius=>{
    const model=radiusMap(defaults.center_lat,defaults.center_lon,radius)!;
    expect(model.tiles.length).toBeLessThanOrEqual(12);
    expect(model.tiles.length).toBeGreaterThan(0);
    for(const tile of model.tiles)expect(tile.url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
    for(const point of model.ring.split(" ")){
      const [x,y]=point.split(",").map(Number);
      expect(x).toBeGreaterThan(0);expect(x).toBeLessThan(MAP_WIDTH);
      expect(y).toBeGreaterThan(0);expect(y).toBeLessThan(MAP_HEIGHT);
    }
    for(const bearing of [0,45,90,135,180,270]){
      const point=radiusPoint(defaults.center_lat,defaults.center_lon,radius,bearing);
      expect(distanceKm(defaults.center_lat,defaults.center_lon,point.lat,point.lon)).toBeCloseTo(radius,2);
    }
  });
  it("uses a wider zoom as radius increases",()=>{
    expect(radiusMap(52.8,17.2,1)!.zoom).toBeGreaterThan(radiusMap(52.8,17.2,150)!.zoom);
  });
});
