import {describe,it,expect,vi} from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
vi.mock("@/lib/tenders/radius-map",()=>import("../lib/tenders/radius-map"));
vi.mock("@/lib/tenders/basemap",()=>import("../lib/tenders/basemap"));
vi.mock("@/lib/tenders/basemap/county-polygons",()=>import("../lib/tenders/basemap/county-polygons"));
vi.mock("../components/company/TenderOfflineBasemap",()=>({default:()=>null}));
import TenderRadiusMap from "../components/company/TenderRadiusMap";
const base={lat:52.808,lon:17.199,radius:60,area:"Wągrowiec",showTiles:false};
const render=(extra:Partial<Parameters<typeof TenderRadiusMap>[0]>={})=>renderToStaticMarkup(createElement(TenderRadiusMap,{...base,...extra}));
describe("interactive radius dock",()=>{
 it("renders one accessible slider inside the dedicated radius frame and keeps the separate canvas",()=>{
  const html=render({onRadiusChange:()=>{},radiusProfile:{saved:60,canSave:true,saving:false,onSave:()=>{},onReset:()=>{}}});
  expect(html.match(/type="range"/g)).toHaveLength(1);
  expect(html).toContain('data-radius-editable="true"');expect(html).toContain('aria-label="Promień wyszukiwania w kilometrach"');expect(html).toContain('aria-valuetext="60 kilometrów"');
  expect(html.indexOf('data-radius-editable="true"')).toBeLessThan(html.indexOf('type="range"'));
  expect(html.indexOf('type="range"')).toBeLessThan(html.indexOf('aria-label="Interaktywna mapa.'));
  expect(html).toContain("Zapisany zakres skanera");expect(html).not.toContain("Zapisz promień skanera");
 });
 it("shows explicit save and reset only for a changed authorized preview; read-only preview cannot save",()=>{
  const profile={saved:40,canSave:true,saving:false,onSave:()=>{},onReset:()=>{}};
  const writable=render({onRadiusChange:()=>{},radiusProfile:profile});expect(writable).toContain("Podgląd · zapisano 40 km");expect(writable).toContain("Zapisz promień skanera");expect(writable).toContain("Przywróć zapisany");
  const readonly=render({onRadiusChange:()=>{},radiusProfile:{...profile,canSave:false}});expect(readonly).not.toContain("Zapisz promień skanera");expect(readonly).toContain("Przywróć zapisany");
 });
 it("renders real county areas separately and allows keyboard selection",()=>{
   const html=render();expect(html).toContain('data-counties-in-radius="21"');expect(html).toContain('data-county-terc="3217"');expect(html).toContain('aria-label="Podświetl powiat przecinający promień"');expect(html).not.toContain('data-active-county=');
 });
 it("omits the editable dock entirely if no radius handler and displays invalid location safely",()=>{
  expect(render()).not.toContain('type="range"');expect(render({lat:Infinity,onRadiusChange:()=>{}})).toContain("Wprowadź poprawne współrzędne");
 });
});

it("supports the Wągrowiec-specific max 60 km without changing generic map ranges",()=>{const html=render({radiusMax:60,onRadiusChange:()=>{}});expect(html).toContain('max="60"');expect(html).toContain('aria-label="Zwiększ promień o 5 km" disabled=""');});
