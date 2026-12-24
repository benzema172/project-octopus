import {money} from "./market-comparison";
import {equipmentModeLabels,type EquipmentPartMode} from "./equipment-plan";

export type TransportPlan={
 version:1;quantity:number;unit:string;material:string;
 volume:number;swell:number;density:number;
 billing:"km"|"trip"|"included";capacity:number|null;payload:number|null;
 loadedKm:number|null;returnKm:number|null;rate:number;tollsPerTrip:number;
 loadingMode:EquipmentPartMode;loadingCost:number;
 disposalMode:"tonne"|"m3"|"fixed"|"included"|"elsewhere"|"not_needed";disposalRate:number;
 route:string;source:string;disposalSource:string;reviewed:true;
};
export const transportBillingLabels={km:"Stawka za km",trip:"Stawka za pełny kurs",included:"Dostawa w cenie materiału / transport już rozliczony"} as const;
export const disposalModeLabels={tonne:"Opłata za tonę",m3:"Opłata za luźny m³",fixed:"Cena łączna za odbiór",included:"W cenie przewoźnika",elsewhere:"Ujęto osobno w kosztorysie",not_needed:"Nie dotyczy"} as const;
const object=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const keys=["version","quantity","unit","material","volume","swell","density","billing","capacity","payload","loadedKm","returnKm","rate","tollsPerTrip","loadingMode","loadingCost","disposalMode","disposalRate","route","source","disposalSource","reviewed"];
const text=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max&&Math.abs(x*1000-Math.round(x*1000))<1e-5;
const cash=(x:unknown)=>typeof x==="number"&&x<=100_000_000?money(x):null;
const charge=(x:unknown):x is EquipmentPartMode=>typeof x==="string"&&Object.hasOwn(equipmentModeLabels,x);
const disposal=(x:unknown):x is TransportPlan["disposalMode"]=>typeof x==="string"&&Object.hasOwn(disposalModeLabels,x);
const rounded=(x:number)=>Math.round(x+1e-7);
/** A trip is charged in full, even with a partial final load. Loose density is
 * mass per loose cubic metre. Supplier-included transport uses no guessed trips. */
export function calculateTransportPlan(input:unknown){
 const x=object(input);
 if(!x||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k))||x.version!==1||x.reviewed!==true||
 !(typeof x.quantity==="number"&&Number.isFinite(x.quantity)&&x.quantity>0&&x.quantity<=1e9)||!text(x.unit,24)||!text(x.material,100)||!number(x.volume,0.001,1e6)||!number(x.swell,1,5)||!number(x.density,0.001,20)||!text(x.route,300)||!text(x.source,300)||!text(x.disposalSource,300)||!charge(x.loadingMode)||!disposal(x.disposalMode))return null;
 const rate=cash(x.rate),toll=cash(x.tollsPerTrip),loading=cash(x.loadingCost),disposalRate=cash(x.disposalRate);
 if(rate===null||toll===null||loading===null||disposalRate===null||(x.loadingMode==="separate"?loading<=0:loading!==0))return null;
 const looseM3=x.volume*x.swell,massT=looseM3*x.density;
 let trips:number|null=null,usableCapacity:number|null=null,totalKm:number|null=null,base=0,tolls=0;
 if(x.billing==="included"){
  if(x.capacity!==null||x.payload!==null||x.loadedKm!==null||x.returnKm!==null||rate!==0||toll!==0)return null;
 }else if(x.billing==="km"||x.billing==="trip"){
  if(!number(x.capacity,0.001,300)||!number(x.payload,0.001,100)||!number(x.loadedKm,0.001,1e5)||!number(x.returnKm,0,1e5))return null;
  usableCapacity=Math.min(x.capacity,x.payload/x.density);
  const quotient=Math.max(looseM3/x.capacity,massT/x.payload);
  // Tolerance only for machine arithmetic at an exact integer boundary.
  trips=Math.ceil(quotient-Math.min(1e-10,Number.EPSILON*Math.max(1,quotient)*8));
  if(!Number.isSafeInteger(trips)||trips<1||trips>1e6)return null;
  totalKm=trips*(x.loadedKm+x.returnKm);
  base=rounded(rate*(x.billing==="km"?totalKm:trips));
  tolls=toll*trips;
 }else return null;
 const quantity=x.disposalMode==="tonne"?massT:x.disposalMode==="m3"?looseM3:x.disposalMode==="fixed"?1:0;
 if(quantity===0&&disposalRate!==0)return null;
 const disposalCents=rounded(disposalRate*quantity),transportCents=base+tolls+loading;
 if(!Number.isSafeInteger(transportCents)||!Number.isSafeInteger(disposalCents)||transportCents+disposalCents>1e10)return null;
 const transportTotal=transportCents/100,disposalTotal=disposalCents/100;
 const transportUnit=transportTotal/x.quantity,disposalUnit=disposalTotal/x.quantity;
 if(!Number.isFinite(transportUnit)||!Number.isFinite(disposalUnit)||transportUnit>1e12||disposalUnit>1e12)return null;
 return {looseM3,massT,trips,usableCapacity,totalKm,base:base/100,tolls:tolls/100,loading:loading/100,transportTotal,disposalTotal,transportUnit,disposalUnit,total:transportTotal+disposalTotal};
}
export function transportPlanMatches(plan:unknown,quantity:unknown,unit:unknown,transport:unknown,disposal:unknown){
 const c=calculateTransportPlan(plan),x=object(plan);
 return !!c&&x?.quantity===quantity&&x?.unit===unit&&transport===c.transportUnit&&disposal===c.disposalUnit;
}
const fmt=(n:number)=>String(Math.round(n*1e6)/1e6);
export function describeTransportPlan(value:unknown){
 const c=calculateTransportPlan(value);if(!c)return "";
 const p=value as TransportPlan;
 return `Transport: ${p.material}, ${p.volume} m³ × ${p.swell} = ${fmt(c.looseM3)} luźnych m³, gęstość ${p.density} t/m³, ${fmt(c.massT)} t. ${transportBillingLabels[p.billing]}; ${c.trips===null?"brak założonej liczby kursów":`${c.trips} kursów, pojemność ${p.capacity} m³, ładowność ${p.payload} t, ${p.loadedKm}+${p.returnKm} km, ${fmt(c.totalKm!)} km łącznie, stawka ${p.rate} zł, opłaty/kurs ${p.tollsPerTrip} zł`}. Załadunek: ${equipmentModeLabels[p.loadingMode]}, ${p.loadingCost} zł. Trasa ${p.route}; źródło ${p.source}; transport netto ${c.transportTotal} zł. Odbiór: ${disposalModeLabels[p.disposalMode]}, stawka ${p.disposalRate} zł, ${c.disposalTotal} zł netto; źródło ${p.disposalSource}.`;
}
