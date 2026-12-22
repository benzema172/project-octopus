import {describe,it,expect} from "vitest";
import {parseRotationRead,rotationValidation,rotationRunLabel,rotationBounds,rotationScope} from "../components/company/tender-rotation-view";
import {ROTATION_DEFAULTS,type RotationSettings} from "../lib/tenders/regional-rotation";
const enabled:RotationSettings={enabled:true,provinces:["PL30","PL04"],windows:["recent","d15-22"],cadence_days:2};
describe("rotation settings UI trust rules",()=>{
 it("starts disabled with no scope and requires explicit valid settings + BZP readiness to enable",()=>{
  expect(ROTATION_DEFAULTS.enabled).toBe(false);expect(ROTATION_DEFAULTS.provinces).toEqual([]);expect(rotationValidation(ROTATION_DEFAULTS,false)).toBeNull();
  expect(rotationValidation({...enabled,provinces:[]},true)).toBeTruthy();expect(rotationValidation(enabled,false)).toBeTruthy();expect(rotationValidation(enabled,true)).toBeNull();
  expect(rotationValidation({...enabled,provinces:["PL02","PL04","PL06","PL08","PL10"]},true)).toBeTruthy();
 });
 it("does not label dispatch reservations or partial/error/running as successful fetches",()=>{
  expect(rotationRunLabel(null,true).label).toContain("bez potwierdzonego");
  expect(rotationRunLabel(null,false).label).toContain("Brak zarejestrowanego");
  expect(rotationRunLabel("ok",true).tone).toBe("ok");
  for(const status of ["partial","error","running","unknown"])expect(rotationRunLabel(status,true).tone).not.toBe("ok");
 });
 it("keeps missing publication bounds explicitly unknown and resolves real province/window labels",()=>{
  expect(rotationBounds(null,null)).toBe("Nie zapisano przedziału publikacji");
  expect(rotationBounds("2026-12-01T10:00:00Z","2026-12-10T10:00:00Z")).toContain("1.12.2026");
  expect(rotationScope("PL30","recent")).toContain("wielkopolskie");
 });
 it("parses status without interpreting effectiveEnabled as an installed scheduler",()=>{
  const read=parseRotationRead({settings:enabled,scannerReady:true,effectiveEnabled:true,hourWarsaw:12,lastDispatch:null,nextPlanned:null,coverage:[]});
  expect(read.effectiveEnabled).toBe(true);expect(read.lastDispatch).toBeNull();expect(read.nextPlanned).toBeNull();
  expect(()=>parseRotationRead({settings:{enabled:true},coverage:[]})).toThrow();
 });
});
