import type {EstimateRow} from "./estimates";
import {calculateTransportPlan,transportPlanMatches} from "./transport-plan";
export type SoilBalance={
 version:1;quantity:number;unit:string;bank:number;unsuitable:number;reuseBank:number;retainBank:number;
 reuseCompactedRatio:number;fillCompacted:number;importLooseFactor:number;exportSwell:number;
 exportRowId:string|null;exportMode:"transport_plan"|"manual"|"none";
 importRowId:string|null;importBasis:"loose"|"compacted"|"none";source:string;allocationNote:string;reviewed:true;
};
const keys=["version","quantity","unit","bank","unsuitable","reuseBank","retainBank","reuseCompactedRatio","fillCompacted","importLooseFactor","exportSwell","exportRowId","exportMode","importRowId","importBasis","source","allocationNote","reviewed"];
const obj=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const text=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max&&Math.abs(x*1000-Math.round(x*1000))<1e-5;
const ml=(v:number)=>Math.round(v*1000);
const m3=(unit:unknown)=>typeof unit==="string"&&/^m(?:3|³|\^3)$/i.test(unit.trim());
const approximately=(a:number,b:number)=>Math.abs(a-b)<=1e-6;
/** All excavation allocations use bank m³; filling demand is compacted m³.
 * Ratios must be confirmed from project/geotechnical or supplier data. */
export function calculateSoilBalance(value:unknown){
 const x=obj(value);
 if(!x||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k))||x.version!==1||x.reviewed!==true||
 !(typeof x.quantity==="number"&&Number.isFinite(x.quantity)&&x.quantity>0&&x.quantity<=1e9)||!text(x.unit,24)||
 !number(x.bank,0.001,1e6)||!number(x.unsuitable,0,1e6)||!number(x.reuseBank,0,1e6)||!number(x.retainBank,0,1e6)||
 !number(x.reuseCompactedRatio,0.001,3)||!number(x.fillCompacted,0,1e6)||!number(x.importLooseFactor,1,5)||!number(x.exportSwell,1,5)||
 !text(x.source,500)||!text(x.allocationNote,500)||!(x.exportRowId===null||text(x.exportRowId,200))||!(x.importRowId===null||text(x.importRowId,200))||
 typeof x.exportMode!=="string"||!["transport_plan","manual","none"].includes(x.exportMode)||typeof x.importBasis!=="string"||!["loose","compacted","none"].includes(x.importBasis)||
 (m3(x.unit)&&!approximately(x.bank,x.quantity)))return null;
 const bankMl=ml(x.bank),unsuitableMl=ml(x.unsuitable),reuseMl=ml(x.reuseBank),retainMl=ml(x.retainBank);
 if(unsuitableMl+reuseMl+retainMl>bankMl)return null;
 const exportBank=(bankMl-reuseMl-retainMl)/1000,exportLoose=exportBank*x.exportSwell;
 const reuseCompacted=reuseMl*ml(x.reuseCompactedRatio)/1e6;
 const fillCompacted=ml(x.fillCompacted)/1000;
 if(reuseCompacted-fillCompacted>1e-9)return null;
 const importCompacted=Math.max(0,fillCompacted-reuseCompacted),importLoose=importCompacted*x.importLooseFactor;
 // Optional links may be unresolved in a working revision, but modes cannot falsely claim no allocation.
 if(exportBank===0&&(x.exportMode!=="none"||x.exportRowId!==null)||exportBank>0&&x.exportMode==="none"&&x.exportRowId!==null)return null;
 if(importCompacted===0&&(x.importBasis!=="none"||x.importRowId!==null)||importCompacted>0&&x.importBasis==="none"&&x.importRowId!==null)return null;
 return {bank:x.bank,unsuitable:x.unsuitable,reuseBank:x.reuseBank,retainBank:x.retainBank,exportBank,exportLoose,reuseCompacted,fillCompacted,importCompacted,importLoose};
}
export function soilBalanceMatches(plan:unknown,quantity:unknown,unit:unknown){
 const x=obj(plan);return !!calculateSoilBalance(plan)&&x?.quantity===quantity&&x?.unit===unit;
}
export type SoilLinkIssue={rowId:string;variant:string;message:string};
/** A separate linked export row must actually appear in the same variant;
 * never invent a price/quantity. Repeated links are ambiguous, requiring split rows. */
export function reviewSoilLinks(rows:readonly EstimateRow[],pricedIds:ReadonlySet<string>,variant:string):SoilLinkIssue[]{
 const relevant=rows.filter(r=>r.applies_to.includes(variant)),map=new Map(relevant.map(r=>[r.id,r]));
 const result:SoilLinkIssue[]=[],targets=new Map<string,string>();
 for(const row of relevant){
  if(!row.soil_balance)continue;
  const p=row.soil_balance,c=calculateSoilBalance(p);
  if(!c)continue;
  const report=(message:string)=>result.push({rowId:row.id,variant,message});
  const claim=(id:string)=>{const prev=targets.get(id);if(prev){report("Ta sama pozycja rozlicza więcej niż jeden strumień bilansu: "+id+". Rozdziel zakres, aby uniknąć dublowania.");return false;}targets.set(id,row.id);return true;};
  if(c.exportBank>0){
   const target=p.exportRowId?map.get(p.exportRowId):undefined;
   if(!target||!pricedIds.has(target.id)||p.exportMode==="none")report("Powiąż wycenioną pozycję wywozu i odbioru z bilansem gruntu.");
   else if(claim(target.id)&&p.exportMode==="transport_plan"){
    const plan=target.transport_plan;
    if(!plan||!transportPlanMatches(plan,target.quantity,target.unit,target.transport,target.disposal)||
     !approximately(plan.volume,c.exportBank)||!approximately(plan.swell,p.exportSwell)||!calculateTransportPlan(plan))report("Objętość wywozu i spulchnienie w kalkulatorze transportu nie odpowiadają bilansowi.");
   }
  }
  if(c.importCompacted>0){
   const target=p.importRowId?map.get(p.importRowId):undefined,expected=p.importBasis==="loose"?c.importLoose:c.importCompacted;
   if(!target||!pricedIds.has(target.id)||p.importBasis==="none")report("Powiąż wycenioną pozycję materiału dowożonego z bilansem gruntu.");
   else if(claim(target.id)&&(!m3(target.unit)||!approximately(target.quantity,expected)))report("Obmiar dowożonego materiału nie odpowiada wybranej objętości bilansu (m³).");
  }
 }
 return result;
}
const fmt=(n:number)=>String(Math.round(n*1e6)/1e6);
export function describeSoilBalance(value:unknown){
 const c=calculateSoilBalance(value);if(!c)return "";
 const p=value as SoilBalance;
 return `Bilans mas: wykop ${c.bank} m³ w gruncie (nieprzydatne ${c.unsuitable}); odzysk ${c.reuseBank} m³ × ${p.reuseCompactedRatio} = ${fmt(c.reuseCompacted)} m³ po zagęszczeniu; pozostaje na terenie ${c.retainBank} m³ w gruncie; wywóz ${fmt(c.exportBank)} m³ × ${p.exportSwell} = ${fmt(c.exportLoose)} luźnych m³ (ID ${p.exportRowId??"brak"}, ${p.exportMode==="transport_plan"?"kalkulator transportu":p.exportMode==="manual"?"wycena ręczna":"do ustalenia / brak"}); zapotrzebowanie zasypki ${c.fillCompacted} m³ zagęszczonych; dowóz ${fmt(c.importCompacted)} m³ zagęszczonych × ${p.importLooseFactor} = ${fmt(c.importLoose)} luźnych m³ (ID ${p.importRowId??"brak"}, ${p.importBasis==="loose"?"obmiar luźny":p.importBasis==="compacted"?"obmiar zagęszczony":"do ustalenia / brak"}). Źródło: ${p.source}; rozliczenie: ${p.allocationNote}.`;
}
