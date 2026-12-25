import {money} from "./market-comparison";
import {validPurchaseDate} from "./material-purchase-basis";
import type {EstimateRow,EstimateResult} from "./estimates";

export const SUB_COSTS=["material","labor","equipment","transport","disposal","other"] as const;
export type SubCost=typeof SUB_COSTS[number];
export const SUB_LABELS:Record<SubCost,string>={material:"Materiały",labor:"Robocizna",equipment:"Sprzęt",transport:"Transport",disposal:"Wywóz / utylizacja",other:"Pozostałe koszty"};
export type SubCostPart={mode:"included"|"separate"|"not_applicable"|"unknown";net:number;note:string};
export type SubcontractOffer={id:string;bidder:string;source:string;amount:number;priceType:"net"|"gross";vat:number|null;expires:string|null;coverage:"full"|"partial"|"unknown";scopeNote:string;parts:Record<SubCost,SubCostPart>;reviewed:boolean};
export type SubScopeRow={id:string;label:string;reference:string;unit:string;quantity:number};
export type SubcontractPackage={id:string;name:string;scope:SubScopeRow[];offers:SubcontractOffer[]};
export const SUB_PACKAGE_LIMIT=6,SUB_OFFER_LIMIT=8,SUB_SCOPE_LIMIT=30;
const obj=(x:unknown):Record<string,unknown>|null=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const txt=(x:unknown,min:number,max:number):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max;
const ident=(x:unknown):x is string=>txt(x,1,100);
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>0&&x<=1e9;
const norm=(s:string)=>s.normalize("NFC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const price=(x:unknown)=>{const c=money(x);return c!==null&&c>0?c:null;};
export function validSubcontractOffer(value:unknown):value is SubcontractOffer{
 const x=obj(value);if(!x||!exact(x,["id","bidder","source","amount","priceType","vat","expires","coverage","scopeNote","parts","reviewed"])||!ident(x.id)||!txt(x.bidder,1,150)||!txt(x.source,3,300)||price(x.amount)===null||(x.priceType!=="net"&&x.priceType!=="gross")||(x.vat!==null&&![0,5,8,23].includes(x.vat as number))||(x.expires!==null&&!validPurchaseDate(x.expires))||(typeof x.coverage!=="string"||!["full","partial","unknown"].includes(x.coverage))||!txt(x.scopeNote,3,600)||typeof x.reviewed!=="boolean")return false;
 const parts=obj(x.parts);if(!parts||!exact(parts,[...SUB_COSTS]))return false;
 return SUB_COSTS.every(k=>{const p=obj(parts[k]);if(!p||!exact(p,["mode","net","note"])||(typeof p.mode!=="string"||!["included","separate","not_applicable","unknown"].includes(p.mode))||!txt(p.note,p.mode==="separate"||p.mode==="not_applicable"?3:0,300))return false;
  const n=money(p.net);return n!==null&&(p.mode==="separate"?n>0:n===0);
 });
}
export function validSubcontractPackages(v:unknown):v is SubcontractPackage[]{
 if(!Array.isArray(v)||v.length>SUB_PACKAGE_LIMIT)return false;
 const ids=new Set<string>();
 return v.every(raw=>{const p=obj(raw);if(!p||!exact(p,["id","name","scope","offers"])||!ident(p.id)||ids.has(p.id)||!txt(p.name,1,150)||!Array.isArray(p.scope)||!p.scope.length||p.scope.length>SUB_SCOPE_LIMIT||!Array.isArray(p.offers)||p.offers.length>SUB_OFFER_LIMIT)return false;ids.add(p.id);
  const scopeIds=new Set<string>(),offerIds=new Set<string>(),offers=new Set<string>();
  if(!p.scope.every(raw=>{const r=obj(raw);if(!r||!exact(r,["id","label","reference","unit","quantity"])||!ident(r.id)||scopeIds.has(r.id)||!txt(r.label,1,250)||!txt(r.reference,0,500)||!txt(r.unit,1,30)||!finite(r.quantity))return false;scopeIds.add(r.id);return true;}))return false;
  return p.offers.every(o=>{if(!validSubcontractOffer(o)||offerIds.has(o.id))return false;offerIds.add(o.id);const k=norm(o.bidder)+"\0"+norm(o.source);if(offers.has(k))return false;offers.add(k);return true;});
 });
}
export function snapshotSubScope(row:EstimateRow):SubScopeRow{return {id:row.id,label:row.label,reference:row.reference??"",unit:row.unit,quantity:row.quantity};}
export function localWarsawDate(now:Date=new Date()){
 return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
export function evaluateSubcontractOffer(o:SubcontractOffer,today:string){
 if(!validSubcontractOffer(o)||!validPurchaseDate(today))return {baseNet:null,extraNet:null,totalNet:null,reasons:["Nieprawidłowe dane."],comparable:false};
 const amount=money(o.amount)!;
 const base=o.priceType==="net"?amount:o.vat===null?null:Math.round(amount*100/(100+o.vat));
 const extra=SUB_COSTS.reduce((a,k)=>a+money(o.parts[k].net)!,0);
 const total=base===null?null:base+extra;
 const reasons:string[]=[];
 if(base===null)reasons.push("Brak stawki VAT dla ceny brutto.");
 if(o.coverage!=="full")reasons.push("Niepełny lub nieustalony zakres.");
 if(o.expires===null)reasons.push("Nieustalona ważność oferty.");
 else if(o.expires<today)reasons.push("Oferta wygasła.");
 if(!o.reviewed)reasons.push("Brak potwierdzenia rozłączności i zakresu.");
 if(SUB_COSTS.some(k=>o.parts[k].mode==="unknown"))reasons.push("Nieustalone składniki kosztów.");
 if(!SUB_COSTS.some(k=>o.parts[k].mode==="included"))reasons.push("Brak zakresu potwierdzonego w ofercie.");
 if(total!==null&&(!Number.isSafeInteger(total)||total>1e13))reasons.push("Kwota poza bezpiecznym zakresem.");
 const comparable=reasons.length===0&&total!==null;
 return {baseNet:base===null?null:base/100,extraNet:extra/100,totalNet:total===null||total>1e13?null:total/100,reasons,comparable};
}
export function compareSubcontractPackage(p:SubcontractPackage,rows:readonly EstimateRow[],result:EstimateResult,today:string){
 const current=new Map(rows.map(r=>[r.id,r]));
 const stale=p.scope.some(s=>{const r=current.get(s.id);return !r||!r.applies_to.includes("full")||r.label!==s.label||(r.reference??"")!==s.reference||r.unit!==s.unit||r.quantity!==s.quantity;});
 const ids=new Set(p.scope.map(s=>s.id)),lines=result.variants.full.rows.filter(l=>ids.has(l.row.id));
 const overlap=result.issues.some(i=>i.code==="possible_overlap"&&i.variant==="full"&&((i.rowId&&ids.has(i.rowId))||(i.relatedRowId&&ids.has(i.relatedRowId))));
 const complete=!stale&&!overlap&&lines.length===p.scope.length&&new Set(lines.map(l=>l.row.id)).size===p.scope.length;
 const subtotal=complete?lines.reduce((c,l)=>c+Math.round(l.lineCost*100),0):null;
 const baseline=subtotal!==null&&Number.isSafeInteger(subtotal)?subtotal/100:null;
 const offers=p.offers.map(offer=>({offer,...evaluateSubcontractOffer(offer,today)}));
 const lowest=stale?null:offers.filter(o=>o.comparable&&o.totalNet!==null).reduce<number|null>((a,o)=>a===null?o.totalNet:Math.min(a,o.totalNet!),null);
 return {baseline,stale,overlap,lowest,offers:offers.map(o=>({...o,comparable:o.comparable&&!stale,lowest:!stale&&o.comparable&&o.totalNet===lowest,delta:!stale&&o.comparable&&baseline!==null&&o.totalNet!==null?Math.round((o.totalNet-baseline)*100)/100:null}))};
}
