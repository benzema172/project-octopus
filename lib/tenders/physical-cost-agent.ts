import {signedGrosz} from "./historical-deduction";
import type {EstimateRow,EstimateLine} from "./estimates";
import {equipmentPlanMatches} from "./equipment-plan";
import {transportPlanMatches} from "./transport-plan";
import {dewateringPlanMatches,duplicateDewateringRows} from "./dewatering-plan";
import {reviewSoilLinks} from "./soil-balance";
const components=["equipment","transport","disposal"] as const;
type Component=typeof components[number];
export type PhysicalCostItem={id:string;label:string;reference:string|null;component:Component;value:number|null;quantity:number;unit:string;basis:"calculator"|"reference"|"unverified"|"pending";source:EstimateRow["source"];priceReference:string|null};
const fold=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const excavation=/\b(?:wykop\w*|korytowan\w*|robot\w* ziemn\w*)\b/u;
const water=/\b(?:iglofiltr\w*|odwodni\w*|pomp\w*|agregat\w*|zrzut wod\w*)\b/u;
/** No rate estimate or inferred quantity: inspect only explicit component amounts
 * from valid priced FULL lines. A textual price reference remains unverified. */
export function reviewPhysicalCosts(rows:readonly EstimateRow[],priced:readonly EstimateLine[]){
 const full=rows.filter(r=>r.applies_to.includes("full")),pricedIds=new Set(priced.map(x=>x.row.id)),groups=new Map<Component,PhysicalCostItem[]>(components.map(k=>[k,[]]));
 const seen=new Set<string>(),dupes=new Set<string>();for(const row of full){if(seen.has(row.id))dupes.add(row.id);seen.add(row.id);}
 const index=new Map(priced.map(x=>[x.row.id,x]));
 for(const r of full){
  if(dupes.has(r.id))continue;
  const line=index.get(r.id),known=!!line&&Number.isFinite(line.lineCost)&&r.pricing_state!=="pending";
  const equipmentOk=equipmentPlanMatches(r.equipment_plan,r.quantity,r.unit,r.equipment)||dewateringPlanMatches(r.dewatering_plan,r.quantity,r.unit,r.equipment,r.labor_hours,r.other);
  const transportOk=transportPlanMatches(r.transport_plan,r.quantity,r.unit,r.transport,r.disposal);
  for(const key of components){
   if(!Number.isFinite(r[key])||r[key]<=0)continue;
   const cents=known?signedGrosz(r[key]*r.quantity):null;
   const value=cents===null?null:cents/100;
   const basis:PhysicalCostItem["basis"]=!known?"pending":(key==="equipment"?equipmentOk:transportOk)?"calculator":r.price_reference?.trim()?"reference":"unverified";
   groups.get(key)!.push({id:r.id,label:r.label,reference:r.reference??null,component:key,value,quantity:r.quantity,unit:r.unit,basis,source:r.source,priceReference:r.price_reference??null});
  }
 }
 const review=components.map(key=>{const items=groups.get(key)!;items.sort((a,b)=>(b.value??-1)-(a.value??-1));const total=Math.round(items.reduce((s,x)=>s+(x.value??0),0)*100)/100;
  const needs=items.filter(x=>x.basis!=="calculator");return {key,items:items.slice(0,20),count:items.length,needs:needs.length,total,pending:items.filter(x=>x.basis==="pending").length,calculator:items.filter(x=>x.basis==="calculator").length};});
 const excavationClues=full.filter(r=>!r.historical_deduction&&excavation.test(fold(r.label))&&r.transport===0&&r.disposal===0&&/wywoz|skladow|utylizac/u.test(fold(r.label))).map(r=>({id:r.id,label:r.label,reference:r.reference??null}));
 const groundwater=full.filter(r=>!r.historical_deduction&&water.test(fold(r.label))&&r.equipment>0).map(r=>({id:r.id,label:r.label,basis:r.dewatering_plan?"plan":r.equipment_plan?"equipment":"manual"}));
 const soil=reviewSoilLinks(full,pricedIds,"full"),dewatering=duplicateDewateringRows(full,"full");
 return {review,fullRows:full.length,excavationClues:excavationClues.slice(0,20),excavationCount:excavationClues.length,groundwater:groundwater.slice(0,20),soil:soil.slice(0,30),dewatering:dewatering.slice(0,30),duplicates:dupes.size,partial:dupes.size>0||full.length!==pricedIds.size||review.some(g=>g.count>g.items.length)||excavationClues.length>20||groundwater.length>20||soil.length>30||dewatering.length>30};
}
