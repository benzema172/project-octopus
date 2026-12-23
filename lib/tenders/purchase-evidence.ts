type Row=Record<string,unknown>;
export const PURCHASE_LIMIT=20;
const number=(v:unknown)=>typeof v==="number"||typeof v==="string"&&/^\d+(?:\.\d+)?$/.test(v)?Number(v):NaN;
const date=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
export function purchaseEvidence(item:Row,label:string,unit:string,observations:Row[],lines:Row[],invoices:Row[]){
 if(item.name!==label||item.unit!==unit||item.active!==true||item.item_type!=="material")return [];
 const output=[];
 for(const o of observations.slice(0,PURCHASE_LIMIT)){
  if(o.stock_item_id!==item.id||o.source_type!=="invoice_line"||o.price_stage!=="invoiced"||o.canonical_purchase!==true||o.unit!==unit||!date(o.observed_at)||typeof o.currency!=="string"||!(/^[A-Z]{3}$/.test(o.currency)))continue;
  const matches=lines.filter(l=>l.id===o.source_id);if(matches.length!==1)continue;
  const l=matches[0], found=invoices.filter(i=>i.id===l.invoice_id);if(found.length!==1)continue;
  const i=found[0],qty=number(o.quantity),price=number(o.unit_price_net);
  if(l.stock_item_id!==item.id||l.line_type!=="material"||l.description!==label||l.unit!==unit||!(qty>0&&Number.isFinite(qty)&&price>0&&Number.isFinite(price))||number(l.quantity)!==qty||number(l.unit_price)!==price||!Number.isFinite(number(l.net_amount))||Math.abs(number(l.net_amount)-qty*price)>0.011||i.direction!=="purchase"||!["received","paid","partially_paid"].includes(String(i.status))||i.currency!==o.currency||i.issue_date!==o.observed_at||typeof i.invoice_number!=="string"||!i.invoice_number.trim()||!Number.isInteger(l.line_number)||Number(l.line_number)<1)continue;
  output.push({id:o.id,invoiceNumber:i.invoice_number,lineNumber:l.line_number,date:o.observed_at,quantity:qty,unit,unitPriceNet:price,currency:o.currency,material:label});
 }
 return output;
}
export type PurchaseEvidence=ReturnType<typeof purchaseEvidence>[number];
