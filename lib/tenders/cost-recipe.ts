/** Per-unit material consumption and labour productivity, tied to the exact
 * estimate row. This is a private pricing basis, not an extra estimate variant. */
export type RecipeMaterial={name:string;unit:string;consumption:number;waste:number;purchaseIncrement:number;price:number;delivery:"included"|"separate";source:string};
export type RecipeLabor={name:string;hours:number;source:string};
export type CostRecipe={version:1;label:string;unit:string;quantity:number;materials:RecipeMaterial[];labor:RecipeLabor[];noMaterialReason:string;noLaborReason:string;transport:number;deliveryNote:string;reviewed:true};
export const MAX_RECIPE_MATERIALS=12, MAX_RECIPE_LABOR=8;
const obj=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const txt=(x:unknown,min:number,max:number):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max;
const number=(x:unknown,min:number,max:number):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
const key=(x:string)=>x.normalize("NFC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const cents=(x:number)=>{const c=x*100;return Number.isSafeInteger(Math.round(c+1e-7))?Math.round(c+1e-7):NaN;};
const planKeys=["version","label","unit","quantity","materials","labor","noMaterialReason","noLaborReason","transport","deliveryNote","reviewed"];
export function calculateCostRecipe(value:unknown){
 const x=obj(value);
 if(!x||!exact(x,planKeys)||x.version!==1||x.reviewed!==true||!txt(x.label,1,250)||!txt(x.unit,1,30)||!number(x.quantity,0.000001,1e9)||!number(x.transport,0,1e12)||!txt(x.deliveryNote,8,500)||!Array.isArray(x.materials)||x.materials.length>MAX_RECIPE_MATERIALS||!Array.isArray(x.labor)||x.labor.length>MAX_RECIPE_LABOR||!txt(x.noMaterialReason,x.materials.length?0:8,300)||!txt(x.noLaborReason,x.labor.length?0:8,300))return null;
 const materials=[];const used=new Set<string>();let totalCents=0;
 for(const raw of x.materials){
  const m=obj(raw);
  if(!m||!exact(m,["name","unit","consumption","waste","purchaseIncrement","price","delivery","source"])||!txt(m.name,1,150)||!txt(m.unit,1,30)||!number(m.consumption,0.000001,1e8)||!number(m.waste,0,100)||!number(m.purchaseIncrement,0,1e8)||!number(m.price,0.000001,1e8)||(m.delivery!=="included"&&m.delivery!=="separate")||!txt(m.source,3,300))return null;
  const k=key(m.name)+"\0"+key(m.unit);if(used.has(k))return null;used.add(k);
  const net=x.quantity*m.consumption,loss=net*m.waste/100,required=net+loss;
  const ratio=m.purchaseIncrement?required/m.purchaseIncrement:0;
  // Accept an exact integer multiple within floating-point precision, not a
  // deliberate fractional package. Round once on this row's whole material.
  const packages=m.purchaseIncrement?Math.ceil(ratio-Math.min(1e-8,Number.EPSILON*Math.max(1,ratio)*4)):0;
  const purchased=m.purchaseIncrement?packages*m.purchaseIncrement:required;
  if(!Number.isFinite(purchased)||purchased<=0||purchased>1e12)return null;
  const cost=cents(purchased*m.price);if(!Number.isSafeInteger(cost)||cost<0||cost>1e12)return null;
  totalCents+=cost; if(!Number.isSafeInteger(totalCents)||totalCents>1e12)return null;
  materials.push({net,loss,required,purchased,packages,cost:cost/100});
 }
 const labor=[];const tasks=new Set<string>();let unitHours=0;
 for(const raw of x.labor){
  const l=obj(raw);if(!l||!exact(l,["name","hours","source"])||!txt(l.name,1,150)||!number(l.hours,0.000001,1e6)||!txt(l.source,3,300)||tasks.has(key(l.name)))return null;
  tasks.add(key(l.name));unitHours+=l.hours;const total=x.quantity*l.hours;if(!Number.isFinite(total)||total>1e12)return null;labor.push({unitHours:l.hours,totalHours:total});
 }
 const materialTotal=totalCents/100,materialUnit=materialTotal/x.quantity,totalHours=unitHours*x.quantity;
 if(!number(materialUnit,0,1e12)||!number(totalHours,0,1e12))return null;
 return {materials,labor,materialTotal,materialUnit,unitHours,totalHours};
}
type Current={label:unknown;unit:unknown;quantity:unknown;material:unknown;labor_hours:unknown;transport:unknown};
export function costRecipeMatches(recipe:unknown,row:Current){
 const c=calculateCostRecipe(recipe),p=obj(recipe);
 return !!c&&p?.label===row.label&&p?.unit===row.unit&&p?.quantity===row.quantity&&p?.transport===row.transport&&row.material===c.materialUnit&&row.labor_hours===c.unitHours;
}
export function describeCostRecipe(value:unknown,laborRate:unknown):string{
 const c=calculateCostRecipe(value);if(!c)return "";
 const p=value as CostRecipe;
 const materials=p.materials.map((m,i)=>`${m.name}: ${m.consumption} ${m.unit}/${p.unit} + ${m.waste}% odpadu, zakup ${c.materials[i].purchased.toLocaleString("pl-PL",{maximumFractionDigits:6})} ${m.unit} × ${m.price} zł netto; dostawa ${m.delivery==="included"?"w cenie":"osobno"}; źródło: ${m.source}`).join(" | ");
 const labor=p.labor.map(l=>`${l.name}: ${l.hours} r-g/${p.unit}; źródło: ${l.source}`).join(" | ");
 return `Receptura: ${materials||p.noMaterialReason}; materiał ${c.materialTotal.toFixed(2)} zł netto; ${labor||p.noLaborReason}; ${c.totalHours} r-g${typeof laborRate==="number"&&Number.isFinite(laborRate)?` × ${laborRate} zł`:""}. Dostawa / kontrola transportu: ${p.deliveryNote}. Bez narzutu i zysku.`;
}
