import {calculateCostRecipe,costRecipeMatches} from "./cost-recipe";
import type {EstimateInput} from "./estimates";

const MAX=1e12;
export const MATERIAL_UNITS={
 mass:[["kg",1],["t",1000],["g",0.001]],
 length:[["m",1],["cm",0.01],["mm",0.001]],
 area:[["m²",1],["cm²",0.0001],["mm²",0.000001]],
 volume:[["m³",1],["l",0.001],["ml",0.000001],["cm³",0.000001],["dm³",0.001]],
 pieces:[["szt.",1]],
} as const;
type Family=keyof typeof MATERIAL_UNITS;
type Unit={family:Family;symbol:string;scale:number};
const aliases:Record<string,string>={"mb":"m","m2":"m²","m^2":"m²","cm2":"cm²","cm^2":"cm²","mm2":"mm²","mm^2":"mm²","m3":"m³","m^3":"m³","dm3":"dm³","dm^3":"dm³","cm3":"cm³","cm^3":"cm³","L":"l","szt":"szt."};
export function materialUnit(raw:string):Unit|null{
 const normalized=raw.normalize("NFC").trim(),name=Object.hasOwn(aliases,normalized)?aliases[normalized]:normalized;
 for(const f of Object.keys(MATERIAL_UNITS) as Family[]){const candidate=MATERIAL_UNITS[f].find(([u])=>u===name);if(candidate)return {family:f,symbol:candidate[0],scale:candidate[1]};}
 return null;
}
export function materialConversion(from:string,to:string):number|null{
 const a=materialUnit(from),b=materialUnit(to);return a&&b&&a.family===b.family?a.scale/b.scale:null;
}
export type MaterialSource={rowId:string;rowLabel:string;reference:string;documentRevision:string;materialIndex:number;name:string;unit:string;net:number;loss:number;required:number;purchased:number;increment:number;packages:number;delivery:"included"|"separate";pricingPending:boolean};
export type MaterialGroup={id:string;name:string;family:Family;delivery:"included"|"separate";sources:MaterialSource[]};
export type MaterialIssue={rowId:string;rowLabel:string;reference:string;materialIndex:number|null;reason:"missing_recipe"|"invalid_recipe"|"duplicate_row"|"invalid_row"|"unsupported_unit"|"out_of_range";material?:string;unit?:string};
export type MaterialScan={revision:number;fullRows:number;recipeRows:number;laborOnlyRows:{rowId:string;rowLabel:string;reference:string;reason:string}[];components:number;groups:MaterialGroup[];issues:MaterialIssue[];rejected:boolean};
const good=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=MAX;
const positive=(x:unknown):x is number=>good(x)&&x>0;
const text=(x:unknown,max:number,min=1):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const keyName=(s:string)=>s.normalize("NFC").trim().replace(/\s+/gu," ");
const near=(a:number,b:number)=>Math.abs(a-b)<=Math.max(Number.MIN_VALUE,Number.EPSILON*Math.max(Math.abs(a),Math.abs(b))*8);

export function collectMaterialDemand(input:EstimateInput):MaterialScan{
 const revision=input.revision??0;
 const result:MaterialScan={revision,fullRows:0,recipeRows:0,laborOnlyRows:[],components:0,groups:[],issues:[],rejected:false};
 if(!Number.isSafeInteger(revision)||revision<1||!Array.isArray(input.rows)||input.rows.length>750){result.rejected=true;return result;}
 const counts=new Map<string,number>(),groups=new Map<string,MaterialGroup>();
 for(const r of input.rows)if(r&&typeof r.id==="string")counts.set(r.id,(counts.get(r.id)??0)+1);
 for(const r of input.rows){
  if(!r||!Array.isArray(r.applies_to)||!r.applies_to.includes("full"))continue;
  result.fullRows++;
  const base={rowId:text(r.id,100)?r.id:"nieustalony",rowLabel:text(r.label,250)?r.label:"Nieprawidłowa pozycja",reference:text(r.reference,500,0)?r.reference:""};
  const issue=(reason:MaterialIssue["reason"],materialIndex:number|null=null,material?:string,unit?:string)=>result.issues.push({...base,reason,materialIndex,...(material===undefined?{}:{material}),...(unit===undefined?{}:{unit})});
  if(!text(r.id,100)||!text(r.label,250)||!positive(r.quantity)||!text(r.unit,30)||((r.reference??"")!==base.reference)||!text(r.document_revision??"",250,0)){issue("invalid_row");continue;}
  if(counts.get(r.id)!==1){issue("duplicate_row");continue;}
  const recipe=r.cost_recipe;
  if(!recipe){issue("missing_recipe");continue;}
  const calculation=costRecipeMatches(recipe,r)?calculateCostRecipe(recipe):null;
  if(!calculation){issue("invalid_recipe");continue;}
  result.recipeRows++;
  if(!recipe.materials.length){result.laborOnlyRows.push({...base,reason:recipe.noMaterialReason});continue;}
  recipe.materials.forEach((m,i)=>{
   const c=calculation.materials[i];
   if(!text(m.name,150)||!text(m.unit,30)||!positive(c.net)||!good(c.loss)||!positive(c.required)||!positive(c.purchased)||!good(m.purchaseIncrement)||!Number.isSafeInteger(c.packages)||c.packages<0||!near(c.net+c.loss,c.required)||c.purchased<c.required&&!near(c.purchased,c.required)){issue("out_of_range",i,text(m.name,150)?m.name:undefined,text(m.unit,30)?m.unit:undefined);return;}
   const u=materialUnit(m.unit);if(!u){issue("unsupported_unit",i,m.name,m.unit);return;}
   // Same written specification and delivery mode only: no fuzzy matching or assumed substitutions.
   const name=keyName(m.name),id=JSON.stringify([name,u.family,m.delivery]);
   const g=groups.get(id)??{id,name,family:u.family,delivery:m.delivery,sources:[]};
   g.sources.push({...base,documentRevision:r.document_revision??"",materialIndex:i,name:m.name,unit:m.unit,net:c.net,loss:c.loss,required:c.required,purchased:c.purchased,increment:m.purchaseIncrement,packages:c.packages,delivery:m.delivery,pricingPending:r.pricing_state==="pending"});
   groups.set(id,g);result.components++;
  });
 }
 result.groups=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,"pl")||a.family.localeCompare(b.family)||a.delivery.localeCompare(b.delivery));
 return result;
}
function sum(values:number[]){let total=0,correction=0;for(const value of values){const y=value-correction,t=total+y;correction=(t-total)-y;total=t;}return total;}
export function convertMaterialGroup(group:MaterialGroup,target:string){
 const t=materialUnit(target);if(!t||t.family!==group.family||!group.sources.length||group.sources.length>9000)return null;
 const sources=[];
 for(const s of group.sources){
  const factor=materialConversion(s.unit,t.symbol);if(factor===null)return null;
  const converted={...s,factor,netConverted:s.net*factor,lossConverted:s.loss*factor,requiredConverted:s.required*factor,purchasedConverted:s.purchased*factor,incrementConverted:s.increment*factor};
  if(!positive(converted.netConverted)||!good(converted.lossConverted)||!positive(converted.requiredConverted)||!positive(converted.purchasedConverted)||!good(converted.incrementConverted))return null;sources.push(converted);
 }
 const net=sum(sources.map(s=>s.netConverted)),loss=sum(sources.map(s=>s.lossConverted)),required=sum(sources.map(s=>s.requiredConverted)),separatePurchase=sum(sources.map(s=>s.purchasedConverted));
 if(!positive(net)||!good(loss)||!positive(required)||!positive(separatePurchase)||!near(net+loss,required)||separatePurchase<required&&!near(separatePurchase,required))return null;
 const first=sources[0].incrementConverted,commonIncrement=sources.every(s=>near(first,s.incrementConverted))?first:null;
 return {unit:t.symbol,net,loss,required,separatePurchase,commonIncrement,sources};
}
export type MaterialApproval={unit:string;increment:number;confirmed:true};
export function consolidateMaterialGroup(group:MaterialGroup,review:MaterialApproval){
 if(review.confirmed!==true||!good(review.increment)||group.family==="pieces"&&(!Number.isSafeInteger(review.increment)||review.increment<1))return null;
 const data=convertMaterialGroup(group,review.unit);if(!data)return null;
 let purchase=data.required,packages:number|null=null;
 if(review.increment>0){
  const ratio=data.required/review.increment;
  if(!Number.isFinite(ratio)||ratio<=0||ratio>Number.MAX_SAFE_INTEGER)return null;
  // Use tolerance only within representational precision of a true integer;
  // never intentionally order a partial package.
  const nearest=Math.round(ratio);packages=nearest>=1&&Math.abs(ratio-nearest)<=Math.min(1e-8,Number.EPSILON*Math.max(1,ratio)*4)?nearest:Math.ceil(ratio);
  if(!Number.isSafeInteger(packages)||packages<1)return null;
  purchase=packages*review.increment;
 }
 if(!positive(purchase)||purchase<data.required&&!near(purchase,data.required))return null;
 return {...data,increment:review.increment,packages,purchase,quantityDifference:near(data.separatePurchase,purchase)?0:data.separatePurchase-purchase};
}
export function materialDemandReport(scan:MaterialScan,approvals:Readonly<Record<string,MaterialApproval>>,documentKey:string,recordedAt:string){
 if(scan.rejected||!documentKey||!Number.isFinite(Date.parse(recordedAt)))return null;
 const confirmed=scan.groups.flatMap(g=>{const a=approvals[g.id];const values=a&&consolidateMaterialGroup(g,a);return values?[{id:g.id,name:g.name,family:g.family,delivery:g.delivery,...values}]:[];});
 const accepted=new Set(confirmed.map(c=>c.id)),unreviewed=scan.groups.filter(g=>!accepted.has(g.id));
 return {schema:1,kind:"material_demand_review",revision:scan.revision,documentKey,recordedAt,confirmed,unreviewed,issues:scan.issues,laborOnlyRows:scan.laborOnlyRows,coverage:{fullRows:scan.fullRows,recipeRows:scan.recipeRows,components:scan.components,confirmedGroups:confirmed.length,unreviewedGroups:unreviewed.length,excludedIssues:scan.issues.length},partial:unreviewed.length>0||scan.issues.length>0||scan.fullRows===0,limitation:"Lokalne zestawienie zatwierdzonych grup receptur. Nie dowodzi kompletności projektu, nie ustala kosztu, nie zmienia kosztorysu ani nie składa zamówienia."};
}
const cell=(value:string|number|null)=>{if(value===null)return '""';let t=typeof value==="number"?String(value).replace(".",","):value;if(typeof value==="string"&&/^[\s]*[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
export function materialDemandCsv(report:NonNullable<ReturnType<typeof materialDemandReport>>){
 const rows:(string|number|null)[][]=[["Rewizja",report.revision,"Zestawienie zatwierdzonych grup",report.partial?"CZĘŚCIOWE":"Zatwierdzone grupy receptur","Niezweryfikowane grupy",report.coverage.unreviewedGroups,"Wyłączenia",report.coverage.excludedIssues],["Materiał","Jednostka","Dostawa w recepturze","Netto ilość","Odpad","Wymagane","Zakup osobno","Krok zakupu","Liczba opakowań","Zakup łącznie","Różnica ilości (nie oszczędność)","Składniki","Źródła – ID i nr składnika"]];
 for(const g of report.confirmed)rows.push([g.name,g.unit,g.delivery==="included"?"w cenie":"osobno",g.net,g.loss,g.required,g.separatePurchase,g.increment,g.packages,g.purchase,g.quantityDifference,g.sources.length,g.sources.map(s=>s.rowId+":"+(s.materialIndex+1)).join(" | ")]);
 return "\uFEFF"+rows.map(r=>r.map(cell).join(";")).join("\r\n");
}
