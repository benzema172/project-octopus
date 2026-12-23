import {describe,it,expect} from "vitest";
import {MAP_STAGE_GROUPS,PHASES,PHASE_PARTICIPATION,mapPhaseLabel,mapClusterDistance,matchesPhase} from "../components/company/tender-loop-view";
describe("TenderLoop map presentation",()=>{
 it("groups every existing stage exactly once, without equating analysis with offer submission",()=>{
  expect(MAP_STAGE_GROUPS.flatMap(g=>g.phases).sort()).toEqual(Object.keys(PHASES).sort());
  expect(PHASE_PARTICIPATION.formal).toContain("niezłożona");expect(PHASE_PARTICIPATION.detailed).toContain("niezłożona");expect(PHASE_PARTICIPATION.priced).toContain("niezłożona");expect(PHASE_PARTICIPATION.submitted).toBe("Oferta złożona");
  expect(matchesPhase("formal","participating")).toBe(true);expect(matchesPhase("new","participating")).toBe(false);
  expect(mapPhaseLabel("active")).toContain("obserwowane");expect(mapPhaseLabel("participating")).toContain("oferta złożona");
 });
 it("keeps mobile clusters separated for larger 42px tappable markers",()=>{
  expect(mapClusterDistance(340)*340/640).toBeGreaterThanOrEqual(42);expect(mapClusterDistance(390)*390/640).toBeGreaterThanOrEqual(42);
 });
});
