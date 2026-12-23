import {distanceKm} from "./policy";
import type {BzpProvince} from "./bzp-regions";
import type {SearchCenter} from "./scanner";
// GUGiK official PRG A02 county polygon shortest distance in EPSG:2180,
// fetched 23 Dec 2026. A province/NUTS is a feed prefilter only, not a worksite.
// Exact case admission still uses independent location evidence and radius.
// Include the 21 intersecting counties, including the thin Wałcz district edge.
export const WAGROWIEC_COUNTIES=[
 ["3028","wągrowiecki",0,"PL30","PL411"],["3016","obornicki",6.124,"PL30","PL418"],["3001","chodzieski",9.052,"PL30","PL411"],["0419","żniński",14.501,"PL04","PL617"],["3003","gnieźnieński",16.676,"PL30","PL414"],["3021","poznański",18.248,"PL30","PL418"],["0410","nakielski",20.100,"PL04","PL617"],["3002","czarnkowsko-trzcianecki",27.021,"PL30","PL411"],["3019","pilski",29.880,"PL30","PL411"],["3064","Poznań",36.639,"PL30","PL415"],["3024","szamotulski",39.750,"PL30","PL418"],["0409","mogileński",42.506,"PL04","PL617"],["3030","wrzesiński",44.923,"PL30","PL414"],["3031","złotowski",45.478,"PL30","PL411"],["0403","bydgoski",50.693,"PL04","PL613"],["3025","średzki",51.768,"PL30","PL418"],["0407","inowrocławski",53.315,"PL04","PL617"],["0413","sępoleński",53.579,"PL04","PL618"],["3023","słupecki",58.016,"PL30","PL414"],["0461","Bydgoszcz",58.606,"PL04","PL613"],["3217","wałecki",58.858,"PL32","PL427"]
] as const;
export type LocalSourceScope={label:"Wągrowiec";radius:number;provinces:BzpProvince[];nuts:string[];countyCodes:string[]};
export const WAGROWIEC_MAX_SCAN_RADIUS=60;
export function isWagrowiecCenter(c:SearchCenter){return Number.isFinite(c.center_lat)&&Number.isFinite(c.center_lon)&&distanceKm(52.808,17.199,c.center_lat,c.center_lon)<=0.25;}
export function capWagrowiecScope<T extends SearchCenter>(c:T):T{return isWagrowiecCenter(c)&&c.radius_km>WAGROWIEC_MAX_SCAN_RADIUS?{...c,radius_km:WAGROWIEC_MAX_SCAN_RADIUS}:c;}
export function wagrowiecSourceScope(centers:readonly SearchCenter[]):LocalSourceScope|null{
 if(!centers.length||!centers.every(isWagrowiecCenter))return null;
 const radius=Math.min(WAGROWIEC_MAX_SCAN_RADIUS,Math.max(1,...centers.map(c=>c.radius_km)));
 // Centimeter/metric projection rounding and slight permitted center variance
 // enlarge only the coarse feed prefilter by <1 km, never the worksite radius.
 const overlap=WAGROWIEC_COUNTIES.filter(row=>row[2]<=radius+0.25);
 return {label:"Wągrowiec",radius,provinces:[...new Set(overlap.map(row=>row[3]))],nuts:[...new Set(overlap.map(row=>row[4]))],countyCodes:overlap.map(row=>row[0])};
}
