/** A signed correction copied from a historical estimate. It is not a new
 * measured work item, negative unit price or supplier offer. Its exact source
 * quantity, component rates and original extension stay independently visible. */
export const DEDUCTION_COMPONENTS=["material","labor_hours","equipment","transport","disposal","other"] as const;
type Component=typeof DEDUCTION_COMPONENTS[number];
export type HistoricalDeduction={version:1;sourceFile:string;sourceSha256:string;sourceDate:string;sourceRow:number;baseRowId:string;sourceReference:string;sourceQuantity:number;sourceLaborRate:number;sourceLineCents:number;unit:string;rates:Record<Component,number>};
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const text=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const keys=(x:Record<string,unknown>,expected:readonly string[])=>Object.keys(x).sort().join("|")===[...expected].sort().join("|");
export function signedGrosz(value:number):number|null{
  const cents=Math.abs(value)*100,floor=Math.floor(cents);
  if(!Number.isFinite(cents)||!Number.isSafeInteger(floor))return null;
  const tolerance=Math.min(1e-8,Number.EPSILON*Math.max(1,cents)*4);
  const rounded=cents-floor+tolerance>=0.5?floor+1:floor;
  return Number.isSafeInteger(rounded)?(value<0?-rounded:rounded):null;
}
export function readHistoricalDeduction(value:unknown):HistoricalDeduction|null{
 if(!record(value)||!keys(value,["version","sourceFile","sourceSha256","sourceDate","sourceRow","baseRowId","sourceReference","sourceQuantity","sourceLaborRate","sourceLineCents","unit","rates"])||value.version!==1||!text(value.sourceFile,250)||/[/\\\x00-\x1f]/u.test(value.sourceFile)||typeof value.sourceSha256!=="string"||!/^[a-f0-9]{64}$/.test(value.sourceSha256)||typeof value.sourceDate!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value.sourceDate)||!Number.isFinite(Date.parse(value.sourceDate))||new Date(Date.parse(value.sourceDate)).toISOString().slice(0,10)!==value.sourceDate||!Number.isSafeInteger(value.sourceRow)||!number(value.sourceRow,1,100000)||!text(value.baseRowId,150)||!text(value.sourceReference,600)||!text(value.unit,40)||!number(value.sourceQuantity,-1e9,-0.000001)||!number(value.sourceLaborRate,0,1e6)||!Number.isSafeInteger(value.sourceLineCents)||!number(value.sourceLineCents,-Number.MAX_SAFE_INTEGER,-1)||!record(value.rates)||!keys(value.rates,DEDUCTION_COMPONENTS))return null;
 const rates=value.rates;
 if(DEDUCTION_COMPONENTS.some(k=>!number(rates[k],0,1e9)))return null;
 const extended=DEDUCTION_COMPONENTS.reduce((a,k)=>a+Number(rates[k])*(k==="labor_hours"?Number(value.sourceLaborRate):1),0)*Number(value.sourceQuantity);
 if(signedGrosz(extended)!==value.sourceLineCents)return null;
 return value as unknown as HistoricalDeduction;
}
export function deductionMatchesRow(value:unknown,row:Record<string,unknown>):HistoricalDeduction|null{
 const d=readHistoricalDeduction(value);
 if(!d||row.id===d.baseRowId||row.quantity!==d.sourceQuantity||row.unit!==d.unit||row.reference!==d.sourceReference||row.pricing_state!=="confirmed"||!(row.source==="boq"||row.source==="design")||typeof row.price_reference!=="string"||!row.price_reference.includes(d.sourceFile)||!row.price_reference.includes(d.sourceDate)||DEDUCTION_COMPONENTS.some(k=>row[k]!==d.rates[k])||["material_purchase_basis","cost_recipe","equipment_plan","dewatering_plan","transport_plan","soil_balance"].some(k=>row[k]!==undefined))return null;
 return d;
}
export function describeHistoricalDeduction(value:unknown){
 const d=readHistoricalDeduction(value);
 return d?`Korekta ujemna z archiwum: ${d.sourceFile}, wiersz ${d.sourceRow}; ${d.sourceQuantity} ${d.unit}; ${(d.sourceLineCents/100).toFixed(2)} zł netto przy ${d.sourceLaborRate} zł/r-g; powiązana pozycja ${d.baseRowId}; SHA-256 ${d.sourceSha256}.`:null;
}
