import {money} from "./market-comparison";
import type {EstimateRow} from "./estimates";

export const dewateringMethods={pump:"Pompy odwodnieniowe",wellpoint:"Igłofiltry",combined:"Rozwiązanie łączone (potwierdzone)",other:"Inne odwodnienie",bypass:"Tymczasowe przepompowanie ścieków"} as const;
export type DewateringOption={
 method:keyof typeof dewateringMethods;label:string;suitability:"confirmed"|"unknown"|"excluded";technicalEvidence:string;source:string;
 count:number;periodUnit:"day"|"hour";periods:number;rate:number;
 installationHours:number;operationHours:number;removalHours:number;
 installationService:number;operatorService:number;removalService:number;
 energy:number;mobilization:number;monitoring:number;discharge:number;additional:number;
};
export type DewateringPlan={
 version:1;quantity:number;unit:string;zone:string;kind:"groundwater"|"wastewater";options:DewateringOption[];selected:number;reviewed:true;
};
const keys=["version","quantity","unit","zone","kind","options","selected","reviewed"];
const optionKeys=["method","label","suitability","technicalEvidence","source","count","periodUnit","periods","rate","installationHours","operationHours","removalHours","installationService","operatorService","removalService","energy","mobilization","monitoring","discharge","additional"];
const obj=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const exact=(x:Record<string,unknown>,k:string[])=>Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const txt=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max&&Math.abs(x*1000-Math.round(x*1000))<1e-5;
const cash=(x:unknown)=>typeof x==="number"&&x<=100_000_000?money(x):null;
const cents=(n:number)=>Math.round(n+1e-7);
/** Costs are explicitly supplied for a package, never inferred from water table
 * or modelled engineering suitability. Own labour remains hours at estimate rate. */
export function calculateDewateringPlan(value:unknown,laborRate:unknown,requireConfirmed=true){
 const x=obj(value);
 if(!x||!exact(x,keys)||x.version!==1||x.reviewed!==true||!(typeof x.quantity==="number"&&Number.isFinite(x.quantity)&&x.quantity>0&&x.quantity<=1e9)||
 !txt(x.unit,24)||!txt(x.zone,160)||(x.kind!=="groundwater"&&x.kind!=="wastewater")||!Array.isArray(x.options)||x.options.length<1||x.options.length>3||
 !Number.isInteger(x.selected)||typeof x.selected!=="number"||x.selected<0||x.selected>=x.options.length||
 typeof laborRate!=="number"||!Number.isFinite(laborRate)||laborRate<0||laborRate>1e6)return null;
 const options=[];
 for(const raw of x.options){
  const g=obj(raw);if(!g||!exact(g,optionKeys)||typeof g.method!=="string"||!Object.hasOwn(dewateringMethods,g.method)||(x.kind==="wastewater")!==(g.method==="bypass")||
   !txt(g.label,100)||!txt(g.technicalEvidence,500)||!txt(g.source,500)||typeof g.suitability!=="string"||!["confirmed","unknown","excluded"].includes(g.suitability)||
   !number(g.count,1,1000)||!Number.isInteger(g.count)||!number(g.periods,0.001,100000)||(g.periodUnit!=="hour"&&g.periodUnit!=="day")||
   !number(g.installationHours,0,1e6)||!number(g.operationHours,0,1e6)||!number(g.removalHours,0,1e6))return null;
  const rate=cash(g.rate),installation=cash(g.installationService),operator=cash(g.operatorService),removal=cash(g.removalService),energy=cash(g.energy),mobilization=cash(g.mobilization),monitoring=cash(g.monitoring),discharge=cash(g.discharge),additional=cash(g.additional);
  if(rate===null||installation===null||operator===null||removal===null||energy===null||mobilization===null||monitoring===null||discharge===null||additional===null||
   (g.installationHours>0&&installation>0)||(g.operationHours>0&&operator>0)||(g.removalHours>0&&removal>0))return null;
  const rental=cents(rate*g.count*g.periods),laborHours=g.installationHours+g.operationHours+g.removalHours,
    equipment=rental+energy+mobilization,other=installation+operator+removal+monitoring+discharge+additional,
    labor=cents(laborHours*laborRate*100),total=equipment+other+labor;
  if(!Number.isSafeInteger(total)||total>1e10||equipment/100/x.quantity>1e12||other/100/x.quantity>1e12||laborHours/x.quantity>1e12)return null;
  options.push({rental:rental/100,energy:energy/100,mobilization:mobilization/100,externalService:(installation+operator+removal)/100,monitoring:monitoring/100,discharge:discharge/100,additional:additional/100,laborHours,laborCost:labor/100,equipment:equipment/100,other:other/100,total:total/100,suitability:g.suitability});
 }
 const selected=options[x.selected];
 // A cost comparison is not the technical design. Never price a chosen option without documented suitability.
 if(requireConfirmed&&selected.suitability!=="confirmed")return null;
 return {options,selected,equipmentUnit:selected.equipment/x.quantity,laborUnit:selected.laborHours/x.quantity,otherUnit:selected.other/x.quantity};
}
export function dewateringPlanMatches(plan:unknown,quantity:unknown,unit:unknown,equipment:unknown,laborHours:unknown,other:unknown){
 const x=obj(plan),c=calculateDewateringPlan(plan,0);
 return !!c&&x?.quantity===quantity&&x?.unit===unit&&equipment===c.equipmentUnit&&laborHours===c.laborUnit&&other===c.otherUnit;
}
/** Only duplicate explicitly named zones and service kinds; distinct groundwater
 * and temporary wastewater bypass are legitimate independent requirements. */
export function duplicateDewateringRows(rows:readonly EstimateRow[],variant:string){
 const seen=new Map<string,string>(),dupes:{rowId:string;prior:string}[]=[];
 for(const r of rows){
  if(!r.applies_to.includes(variant)||!r.dewatering_plan)continue;
  const p=r.dewatering_plan,zone=p.zone.trim().normalize("NFKC").replace(/\s+/gu," ").toLocaleLowerCase("pl-PL"),key=p.kind+"|"+zone;
  const prior=seen.get(key);if(prior)dupes.push({rowId:r.id,prior});else seen.set(key,r.id);
 }
 return dupes;
}
export function describeDewateringPlan(value:unknown,laborRate:unknown){
 const c=calculateDewateringPlan(value,laborRate);if(!c)return "";
 const p=value as DewateringPlan;
 return `Odwodnienie / bypass: ${p.zone}, ${p.kind==="groundwater"?"wody gruntowe":"ścieki"}. `+p.options.map((o,i)=>`${i===p.selected?"WYBRANO: ":"Alternatywa: "}${dewateringMethods[o.method]} (${o.label}), technicznie ${o.suitability==="confirmed"?"potwierdzona":o.suitability==="excluded"?"wykluczona":"niepotwierdzona"}; ${o.count} × ${o.periods} ${o.periodUnit==="day"?"dni":"h"} × ${o.rate} zł; montaż/praca/demontaż ${o.installationHours}/${o.operationHours}/${o.removalHours} r-g i usługi zewnętrzne ${o.installationService}/${o.operatorService}/${o.removalService} zł; energia ${o.energy}, mobilizacja ${o.mobilization}, monitoring ${o.monitoring}, zrzut ${o.discharge}, inne ${o.additional} zł; koszt netto przy ${laborRate} zł/r-g: ${c.options[i].total} zł. Dowód techniczny: ${o.technicalEvidence}; ceny: ${o.source}`).join(" | ");
}
