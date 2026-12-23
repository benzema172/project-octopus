import {describe,it,expect} from "vitest";
import {COUNTY_AREA_COUNT,countiesIntersectingRadius,countyDistanceKm,projectCountyAreas,countyAtMapPixel} from "../lib/tenders/basemap/county-polygons";
import {fitRadiusView,mapProjection,panMapView} from "../lib/tenders/radius-map";
const center={lat:52.808,lon:17.199};
// Independently verified on the original (unsimplified) 23.12.2026 PRG WFS
// geometry using GDAL EPSG:2180 point-to-polygon distance, not county seats.
const expected=["3028","3016","3001","0419","3003","3021","0410","3002","3019","3064","3024","0409","3030","3031","0403","3025","0407","0413","3023","0461","3217"];
describe("TenderLoop actual named county areas",()=>{
  it("includes exactly the 21 official county areas intersecting 60km and retains their TERCs",()=>{
    const counties=countiesIntersectingRadius(center.lat,center.lon,60);
    expect(COUNTY_AREA_COUNT).toBe(181);
    expect(counties.map(c=>c.terc).sort()).toEqual([...expected].sort());
    expect(counties.find(c=>c.terc==="3217")?.name).toBe("powiat wałecki");
    expect(counties.find(c=>c.terc==="3064")?.name).toBe("Poznań (miasto na prawach powiatu)");
    expect(countyDistanceKm("3217",center.lat,center.lon)).toBeCloseTo(58.9,0);
    expect(countyDistanceKm("3014",center.lat,center.lon)).toBeGreaterThan(61);
    expect(counties.find(c=>c.terc==="3028")?.distanceKm).toBe(0);
  });
  it("honors the adjustable circle rather than the viewport and keeps stable distinct neighboring colors",()=>{
    const small=countiesIntersectingRadius(center.lat,center.lon,1),medium=countiesIntersectingRadius(center.lat,center.lon,40),large=countiesIntersectingRadius(center.lat,center.lon,150);
    expect(small.map(c=>c.terc)).toEqual(["3028"]);
    expect(medium.length).toBeLessThan(expected.length);expect(large.length).toBeGreaterThan(expected.length);
    expect(medium.find(c=>c.terc==="3028")?.color).toBe(small[0].color);
    expect(medium.find(c=>c.terc==="3016")?.color).not.toBe(small[0].color);
    expect(countiesIntersectingRadius(NaN,17.199,60)).toEqual([]);
    expect(countiesIntersectingRadius(30,110,60)).toEqual([]);
  });
  it("projects actual polygons with holes and hits the same location before and after panning",()=>{
    const data=countiesIntersectingRadius(center.lat,center.lon,60),view=fitRadiusView(center.lat,center.lon,60),shifted=panMapView(view,55,-24);
    const shapes=projectCountyAreas(data,view);expect(shapes.length).toBeGreaterThan(10);
    expect(shapes.every(c=>c.path.startsWith("M")&&c.path.endsWith("Z")&&!c.path.includes("NaN"))).toBe(true);
    expect(countyAtMapPixel(shapes,mapProjection(center,view))).toBe("3028");
    expect(countyAtMapPixel(projectCountyAreas(data,shifted),mapProjection(center,shifted))).toBe("3028");
    const poznan={lat:52.410,lon:16.976611};
    expect(countiesIntersectingRadius(poznan.lat,poznan.lon,1).map(c=>c.terc)).toEqual(["3064"]);
    expect(countyAtMapPixel(shapes,mapProjection(poznan,view))).toBe("3064");
  });
});
