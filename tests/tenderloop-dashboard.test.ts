import {describe,it,expect} from "vitest";
import {tenderLocation,matchesPhase,hasCoordinates,projectPin} from "../components/company/tender-loop-view";
import {radiusMap,MAP_HEIGHT,MAP_WIDTH} from "../lib/tenders/radius-map";
const center={center_lat:52.808,center_lon:17.199,radius_km:40};
describe("TenderLoop dashboard",()=>{
  it("separates known in-radius, borderline, unknown and outside work sites",()=>{
    expect(tenderLocation({latitude:52.808,longitude:17.199},center).bucket).toBe("inside");
    expect(tenderLocation({latitude:53.168,longitude:17.199,location_accuracy_km:2},center).bucket).toBe("borderline");
    expect(tenderLocation({latitude:52.808,longitude:undefined},center).bucket).toBe("unknown");
    expect(tenderLocation({latitude:52.808,longitude:21.199},center).bucket).toBe("outside");
    expect(hasCoordinates({latitude:NaN,longitude:21})).toBe(false);
  });
  it("does not mistake observation or new for formal participation",()=>{
    expect(matchesPhase("observed","participating")).toBe(false);
    expect(matchesPhase("new","participating")).toBe(false);
    expect(matchesPhase("formal","participating")).toBe(true);
    expect(matchesPhase("submitted","participating")).toBe(true);
    expect(matchesPhase("rejected","active")).toBe(false);
    expect(matchesPhase("archived","notParticipating")).toBe(true);
  });
  it("projects confirmed points onto the same mercator map and avoids fake offscreen pins",()=>{
    const zoom=radiusMap(center.center_lat,center.center_lon,40)!.zoom;
    expect(projectPin(center.center_lat,center.center_lon,center.center_lat,center.center_lon,zoom)).toEqual({x:MAP_WIDTH/2,y:MAP_HEIGHT/2,visible:true});
    const north=projectPin(center.center_lat+.1,center.center_lon,center.center_lat,center.center_lon,zoom);
    expect(north.visible).toBe(true);expect(north.y).toBeLessThan(MAP_HEIGHT/2);
    expect(projectPin(52.808,21.199,center.center_lat,center.center_lon,zoom).visible).toBe(false);
  });
});
