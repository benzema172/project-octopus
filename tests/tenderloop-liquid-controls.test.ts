import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const css=readFileSync("components/company/TenderLoop.module.css","utf8");
const scoped=css.slice(css.indexOf("/* V161: scoped interaction contract"));
const loop=readFileSync("components/company/TenderLoop.tsx","utf8");
const estimate=readFileSync("components/company/TenderEstimate.tsx","utf8");
const map=readFileSync("components/company/TenderRadiusMap.module.css","utf8");
describe("TenderLoop liquid interaction contract",()=>{
 it("uses a 44px touch target while leaving geographic marker sizing to the map",()=>{
  expect(scoped).toContain("--tender-touch-target:44px");
  expect(scoped).toContain("button:not([data-site-range],[data-plan-marker])");
  expect(scoped).toContain("label:has(>input:is([type=checkbox],[type=radio]))");
  expect(map).toContain(".rangeBody input[type=range]{height:44px!important;min-height:44px!important}");
 });
 it("keeps feedback semantic, uses lightweight transitions and respects reduced motion",()=>{
  expect(scoped).toContain("button:disabled{cursor:not-allowed}");
  expect(scoped).toContain("[aria-busy=true] button:disabled");
  expect(scoped).toContain("@media(prefers-reduced-motion:reduce)");
  expect(scoped).toContain("animation-duration:.01ms!important");
  expect(scoped).not.toContain("backdrop-filter");
 });
 it("preserves full accessible names when shortening mobile labels",()=>{
  expect(loop).toContain('aria-label={"Wróć: "+WORKSPACE_VIEWS[returnView].label}');
  expect(loop).toContain('aria-label="Zamknij kartę"');
  expect(estimate).toContain('aria-label="Wczytaj ponownie"');
  expect(estimate).toContain('aria-label="Zapisz kosztorys"');
  expect(scoped).toContain(".controlFull{display:none}");
  expect(scoped).toContain(".controlCompact{display:inline}");
 });
});
