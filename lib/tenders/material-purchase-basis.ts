import type {PurchaseEvidence} from "./purchase-evidence";

/** A user-reviewed historical unit price, not a supplier quote or an invoice
 * disclosure. The estimate stores only the data necessary to reproduce the
 * pricing decision. Invoice identifiers and original purchase quantities
 * remain in the separately authorized financial evidence view. */
export type MaterialPurchaseBasis={
 version:1;material:string;unit:string;date:string;unitPriceNet:number;
 quantity:number;transport:number;delivery:"included"|"excluded";deliveryNote:string;reviewed:true;
};
type CurrentRow={label:unknown;unit:unknown;quantity:unknown;material:unknown;transport:unknown};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=1e11;
const positive=(v:unknown):v is number=>finite(v)&&v>0;
const bounded=(v:unknown,min:number,max:number):v is string=>typeof v==="string"&&v===v.trim()&&v.length>=min&&v.length<=max;
export function validPurchaseDate(v:unknown):v is string{
 if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const d=new Date(v+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
export function validMaterialPurchaseBasis(input:unknown):input is MaterialPurchaseBasis{
 if(!input||typeof input!=="object"||Array.isArray(input))return false;
 const v=input as Record<string,unknown>,keys=["version","material","unit","date","unitPriceNet","quantity","transport","delivery","deliveryNote","reviewed"];
 return Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))&&v.version===1&&v.reviewed===true&&
 bounded(v.material,3,250)&&bounded(v.unit,1,30)&&validPurchaseDate(v.date)&&positive(v.unitPriceNet)&&positive(v.quantity)&&finite(v.transport)&&
 (v.delivery==="included"||v.delivery==="excluded")&&bounded(v.deliveryNote,8,300);
}
export function materialPurchaseBasisMatches(value:unknown,row:CurrentRow){
 return validMaterialPurchaseBasis(value)&&value.material===row.label&&value.unit===row.unit&&value.quantity===row.quantity&&
 value.unitPriceNet===row.material&&value.transport===row.transport;
}
export function selectMaterialPurchaseBasis(sample:PurchaseEvidence,row:CurrentRow,delivery:unknown,note:string,reviewed:boolean):MaterialPurchaseBasis|null{
 if(!sample||sample.currency!=="PLN"||sample.material!==row.label||sample.unit!==row.unit||!positive(sample.quantity)||reviewed!==true)return null;
 const candidate={version:1,material:sample.material,unit:sample.unit,date:sample.date,unitPriceNet:sample.unitPriceNet,
 quantity:row.quantity,transport:row.transport,delivery,deliveryNote:note.trim(),reviewed:true};
 return validMaterialPurchaseBasis(candidate)?candidate:null;
}
export function describeMaterialPurchaseBasis(value:unknown):string{
 if(!validMaterialPurchaseBasis(value))return "";
 return `Cena materiału z własnego zakupu (historyczna, wybór użytkownika): ${value.date}, ${value.unitPriceNet} PLN netto/${value.unit}; dostawa ${value.delivery==="included"?"w cenie":"poza ceną"}, kontrola transportu: ${value.deliveryNote}`;
}
