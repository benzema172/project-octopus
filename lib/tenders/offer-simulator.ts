/** Pure what-if arithmetic: never updates an estimate or offer revision. */
export type OfferRates = {overhead:number; profit:number; vat:number};
export type OfferSimulation = {direct:number; overheadAmount:number; breakEvenNet:number; profitAmount:number; net:number; vatAmount:number; gross:number; breakEvenGross:number; profitMargin:number|null};
function cents(value:number):number|null{
  const c=value*100, floor=Math.floor(c);
  if(!Number.isFinite(c)||c<0||!Number.isSafeInteger(floor))return null;
  const tolerance=Math.min(1e-8,Number.EPSILON*Math.max(1,c)*4);
  const rounded=c-floor+tolerance>=0.5?floor+1:floor;
  return Number.isSafeInteger(rounded)?rounded:null;
}
const add=(a:number,b:number)=>Number.isSafeInteger(a+b)?a+b:null;
export function validOfferRates(rates:OfferRates):boolean{
 return Number.isFinite(rates.overhead)&&rates.overhead>=0&&rates.overhead<=1000&&Number.isFinite(rates.profit)&&rates.profit>=0&&rates.profit<=1000&&Number.isFinite(rates.vat)&&rates.vat>=0&&rates.vat<=100;
}
export function simulateOffer(direct:number|null|undefined,rates:OfferRates):OfferSimulation|null{
 if(direct==null||!validOfferRates(rates))return null;
 const d=cents(direct);if(d===null)return null;
 const o=cents((d/100)*(rates.overhead/100));if(o===null)return null;
 const base=add(d,o);if(base===null)return null;
 const p=cents((base/100)*(rates.profit/100));if(p===null)return null;
 const net=add(base,p);if(net===null)return null;
 const tax=cents((net/100)*(rates.vat/100)),breakTax=cents((base/100)*(rates.vat/100));
 if(tax===null||breakTax===null)return null;
 const gross=add(net,tax),breakGross=add(base,breakTax);if(gross===null||breakGross===null)return null;
 return {direct:d/100,overheadAmount:o/100,breakEvenNet:base/100,profitAmount:p/100,net:net/100,vatAmount:tax/100,gross:gross/100,breakEvenGross:breakGross/100,profitMargin:net===0?null:p/net*100};
}
