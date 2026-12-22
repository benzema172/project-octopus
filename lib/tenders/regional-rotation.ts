import {isBzpProvince,isRegionalWindow,type BzpProvince,type RegionalWindow} from "./bzp-regions";
export const ROTATION_CADENCES=[1,2,3,7] as const;
export type RotationCadence=typeof ROTATION_CADENCES[number];
export type RotationSettings={enabled:boolean;provinces:BzpProvince[];windows:RegionalWindow[];cadence_days:RotationCadence};
export const ROTATION_DEFAULTS:RotationSettings={enabled:false,provinces:[],windows:[],cadence_days:1};
export function parseRotationSettings(raw:unknown):RotationSettings|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const x=raw as Record<string,unknown>;
 if(typeof x.enabled!=="boolean"||!Array.isArray(x.provinces)||x.provinces.length>4||!x.provinces.every(isBzpProvince)||new Set(x.provinces).size!==x.provinces.length
   ||!Array.isArray(x.windows)||x.windows.length>6||!x.windows.every(isRegionalWindow)||new Set(x.windows).size!==x.windows.length
   ||!(ROTATION_CADENCES as readonly unknown[]).includes(x.cadence_days)||x.enabled&&(!x.provinces.length||!x.windows.length))return null;
 return {enabled:x.enabled,provinces:x.provinces,windows:x.windows,cadence_days:x.cadence_days as RotationCadence};
}
