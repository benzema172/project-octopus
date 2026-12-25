import {expect,test} from "vitest";
import catalog from "../lib/tenders/local-bip-catalog.json";
import directory from "../lib/tenders/local-bip-unit-directory.json";
import {authorityCoverage,buildBipGapMatrix,communeKind,normalizeDirectory,type CoverageAuthority} from "../lib/tenders/bip-unit-coverage";
import type {BipIndexResult,LocalBipRun} from "../lib/tenders/local-bip-scan";
const x=normalizeDirectory(directory)!;
const fixture=(a:CoverageAuthority,extra:Partial<BipIndexResult>={}):BipIndexResult=>({sourceId:a.id,publisher:a.name,url:a.procurementUrl!,status:"checked",links:4,leadCount:0,hasPlatformLink:false,limited:false,...extra});
const run=(results:BipIndexResult[]):LocalBipRun=>({checkedAt:"2026-12-24T19:00:00Z",results,leads:[],deferred:0});
test("actual 25 Dec official sanitized directory, exact 97 gminy and 21 counties, no contact fields or duplicate IDs",()=>{
 expect(x).not.toBeNull();expect(x.units).toHaveLength(499);expect(x.sourceRows).toBe(13657);
 expect(Object.keys(catalog.exactBoundary.areas)).toHaveLength(97);
 expect(x.units.every(u=>Object.hasOwn(catalog.exactBoundary.areas,u[2]))).toBe(true);
 expect(new Set(x.units.map(u=>u[0])).size).toBe(499);
 expect(x.units.every(u=>u.length===6&&(!u[5]||u[5].startsWith("https://")))).toBe(true);
 const m=buildBipGapMatrix(catalog,x,null);
 expect(m.totals).toMatchObject({communes:97,counties:21,directoryUnits:499,communesWithoutDirectory:23,exactIdLinked:48,registryParentLinked:297,knownDaily:29,checked:0,unavailable:0});
 expect(m.counties.flatMap(c=>c.communes).length).toBe(97);
 expect(m.counties.flatMap(c=>c.authorities).length).toBe(19);
 expect(m.unmapped.length).toBe(32);
 expect(m.communes.find(c=>c.terc==="3217052")?.distance).toBeLessThan(60);
 expect(m.communes.find(c=>c.terc==="3024063")).toBeTruthy(); // Pniewy exact polygon, point-based catalog omitted
});
test("cannot count same named city/rural office location as area of service",()=>{
 const m=buildBipGapMatrix(catalog,x,null),city=m.communes.find(c=>c.terc==="3028011")!,rural=m.communes.find(c=>c.terc==="3028072")!;
 expect(communeKind(city.terc)).toBe("miejska");expect(communeKind(rural.terc)).toBe("wiejska");
 expect(city.units.find(r=>r.unit[0]==="125056")?.authority?.authority.serviceTerc).toBe(rural.terc);
 expect(rural.authorities.find(r=>r.authority.id==="125056")).toBeTruthy();
 expect(city.authorities.some(r=>r.authority.id==="125056")).toBe(false);
 expect(city.units.find(r=>r.unit[0]==="124259")?.status).toBe("platform");
});
test("runtime states from exact target, zero leads not no coverage, no stale/duplicate attribution or parent inheritance",()=>{
 const a=catalog.authorities.find(a=>a.id==="125056")!;
 expect(authorityCoverage(a,fixture(a)).status).toBe("checked");
 expect(authorityCoverage(a,fixture(a,{limited:true})).status).toBe("limited");
 expect(authorityCoverage(a,fixture(a,{status:"unavailable"})).status).toBe("unavailable");
 expect(authorityCoverage(a,fixture(a,{url:"https://another.example/"})).status).toBe("configured");
 expect(buildBipGapMatrix(catalog,x,{...run([fixture(a)]),checkedAt:"bad"}).totals.checked).toBe(0);
 expect(buildBipGapMatrix(catalog,x,run([fixture(a),fixture(a,{status:"unavailable"})])).totals.checked).toBe(0);
 const m=buildBipGapMatrix(catalog,x,run([fixture(a)]));
 expect(m.totals.checked).toBe(1);
 expect(m.units.find(u=>u.unit[0]==="125056")?.status).toBe("checked");
 expect(m.units.filter(u=>u.unit[3]==="125056"&&!u.authority).every(u=>u.status==="unlinked")).toBe(true);
});
test("reject nonpublic-link or unexpected fields, malformed tuples, duplicate source identities",()=>{
 expect(normalizeDirectory({...directory,email:"should not appear"})).toBeNull();
 expect(normalizeDirectory({...directory,units:[[...directory.units[0].slice(0,5),"javascript:alert(1)"]]})).toBeNull();
 expect(normalizeDirectory({...directory,units:[directory.units[0],directory.units[0]]})).toBeNull();
 expect(normalizeDirectory({...directory,units:[[...directory.units[0],"phone"]]})).toBeNull();
});
