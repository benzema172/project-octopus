import {describe,it,expect} from "vitest";
import {globalSearchFilters,buildReadQuery} from "../components/company/tender-paged-index";
describe("TenderLoop central search",()=>{
 it("searches the full saved registry without silently excluding locations, statuses, deadlines or hidden cases",()=>{const f=globalSearchFilters("  Łekno  ",60)!;const q=new URLSearchParams(buildReadQuery("index",f,30));expect(Object.fromEntries(q)).toEqual({format:"index",phase:"all",deadline:"all",location:"all",limit:"30",q:"Łekno",radius:"60"});});
 it("does not switch scope for empty or whitespace-only searches",()=>{expect(globalSearchFilters("  ",null)).toBeNull();});
 it("bounds length and preserves selected radius for location categories",()=>{expect(globalSearchFilters("x".repeat(101),40)).toMatchObject({q:"x".repeat(100),radius:40});});
});
