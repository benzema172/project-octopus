import {money} from "./market-comparison";

export type EquipmentPartMode="included"|"separate"|"elsewhere"|"not_needed";
export type EquipmentGroup={
 label:string; count:number; periodUnit:"hour"|"day"; periods:number; rate:number;
 operatorMode:EquipmentPartMode; operatorCost:number;
 fuelMode:EquipmentPartMode; fuelCost:number; source:string;
};
export type EquipmentPlan={
 version:1; quantity:number; unit:string; groups:EquipmentGroup[];
 mobilization:number; mobilizationNote:string; reviewed:true;
};
export const MAX_EQUIPMENT_GROUPS=8;
const obj=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const txt=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const positive=(x:unknown,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>0&&x<=max;
const mode=(x:unknown):x is EquipmentPartMode=>x==="included"||x==="separate"||x==="elsewhere"||x==="not_needed";
const cash=(x:unknown)=>typeof x==="number"&&x<=100_000_000?money(x):null;
const groupKeys=["label","count","periodUnit","periods","rate","operatorMode","operatorCost","fuelMode","fuelCost","source"];
const planKeys=["version","quantity","unit","groups","mobilization","mobilizationNote","reviewed"];
export const equipmentModeLabels={included:"W stawce najmu",separate:"Dodatkowo w tym kalkulatorze",elsewhere:"Ujęto osobno w kosztorysie",not_needed:"Nie dotyczy"} as const;
/** All rates are quoted net, additional operator/fuel amounts are totals per group,
 * not per machine/period. Mobilization is an explicit total once per row. */
export function calculateEquipmentPlan(value:unknown){
 const x=obj(value);
 if(!x||!exact(x,planKeys)||x.version!==1||x.reviewed!==true||!positive(x.quantity,1e9)||!txt(x.unit,24)||!Array.isArray(x.groups)||x.groups.length===0||x.groups.length>MAX_EQUIPMENT_GROUPS||!txt(x.mobilizationNote,300))return null;
 const mobilization=cash(x.mobilization);if(mobilization===null)return null;
 let rental=0,operator=0,fuel=0;
 const groups=[];
 for(const raw of x.groups){
  const g=obj(raw);if(!g||!exact(g,groupKeys)||!txt(g.label,100)||!txt(g.source,300)||!positive(g.count,1000)||!Number.isInteger(g.count)||!positive(g.periods,100000)||Math.abs(g.periods*1000-Math.round(g.periods*1000))>1e-6||(g.periodUnit!=="hour"&&g.periodUnit!=="day")||!mode(g.operatorMode)||!mode(g.fuelMode))return null;
  const rate=cash(g.rate),oc=cash(g.operatorCost),fc=cash(g.fuelCost);
  if(rate===null||oc===null||fc===null||(g.operatorMode!=="separate"&&oc!==0)||(g.fuelMode!=="separate"&&fc!==0))return null;
  if((g.operatorMode==="separate"&&oc<=0)||(g.fuelMode==="separate"&&fc<=0))return null;
  const base=Math.round(rate*g.count*g.periods+1e-7);
  if(!Number.isSafeInteger(base)||base>1e10)return null;
  rental+=base;operator+=oc;fuel+=fc;
  groups.push({rental:base/100,operator:oc/100,fuel:fc/100,total:(base+oc+fc)/100});
 }
 const cents=rental+operator+fuel+mobilization;
 if(!Number.isSafeInteger(cents)||cents>1e10)return null;
 const total=cents/100,unitCost=total/x.quantity;
 if(!Number.isFinite(unitCost)||unitCost>1e12)return null;
 return {total,unitCost,rental:rental/100,operator:operator/100,fuel:fuel/100,mobilization:mobilization/100,groups};
}
export function equipmentPlanMatches(plan:unknown,quantity:unknown,unit:unknown,equipment:unknown){
 const result=calculateEquipmentPlan(plan),x=obj(plan);
 return !!result&&x?.quantity===quantity&&x?.unit===unit&&typeof equipment==="number"&&equipment===result.unitCost;
}
export function describeEquipmentPlan(plan:unknown):string{
 const calc=calculateEquipmentPlan(plan);
 if(!calc)return "";
 const p=plan as EquipmentPlan;
 return "Sprzęt: "+p.groups.map(g=>`${g.label}: ${g.count} szt. × ${g.periods} ${g.periodUnit==="hour"?"h":"dni"} × ${g.rate} zł; operator: ${equipmentModeLabels[g.operatorMode]} (${g.operatorCost} zł); paliwo: ${equipmentModeLabels[g.fuelMode]} (${g.fuelCost} zł); źródło: ${g.source}`).join(" | ")+` | Mobilizacja ${p.mobilization} zł: ${p.mobilizationNote} | Razem ${calc.total} zł netto / ${p.quantity} ${p.unit}.`;
}
