import {describe,it,expect} from "vitest";
import {buildReadQuery,readCursor,exactLocationCount,assertPaginated,type ReadFilters,type IndexCounts} from "../components/company/tender-paged-index";
const filters:ReadFilters={phase:"active",deadline:"open",location:"local",q:"Łekno + 100%",radius:null};
describe("TenderLoop paginated UI contracts",()=>{
 it("opts in separately and sends literal server filters; default uses saved radius",()=>{
  const index=new URLSearchParams(buildReadQuery("index",filters,30,"opaque cursor"));expect(index.get("format")).toBe("index");expect(index.get("phase")).toBe("active");expect(index.get("deadline")).toBe("open");expect(index.get("location")).toBe("local");expect(index.get("q")).toBe("Łekno + 100%");expect(index.has("radius")).toBe(false);expect(index.get("cursor")).toBe("opaque cursor");
  const map=new URLSearchParams(buildReadQuery("map",{...filters,radius:150},250,"unused"));expect(map.get("format")).toBe("map");expect(map.get("radius")).toBe("150");expect(map.has("cursor")).toBe(false);
 });
 it("backs cursor stack and never reuses a token for changed query or expired reference",()=>{
  const state={key:"A",cursors:["one","two"],startedAt:1000};expect(readCursor(state,"A",2000)).toEqual({cursor:"two",page:3,cursors:["one","two"]});expect(readCursor(state,"B",2000).page).toBe(1);expect(readCursor(state,"A",3601000).cursor).toBeNull();
 });
 it("counts facets from whole server result, not page length, without counting mixed twice",()=>{
  const counts:IndexCounts={total:36,workspaceTotal:400,mapTotal:36,phaseCounts:{new:35},locationCounts:{inside:30,borderline:3,mixed:3,unknown:50,outside:314},deadlineCounts:{open:36},worksiteSubsetCounts:{partial:10,multi:8}};
  expect(exactLocationCount(counts,"local")).toBe(36);expect(exactLocationCount(counts,"all")).toBe(400);expect(exactLocationCount(counts,"partial")).toBe(10);expect(exactLocationCount(counts,"multi")).toBe(8);expect(exactLocationCount({...counts,worksiteSubsetCounts:undefined},"partial")).toBeNull();
 });
 it("does not silently accept the historical 250-row legacy payload as complete",()=>{
  expect(()=>assertPaginated({tenders:[]},"index")).toThrow("paginowanego indeksu");
 });
});
