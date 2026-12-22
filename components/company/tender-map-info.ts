import {deadlineInfo} from "../../lib/tenders/offer-review";
export type TenderValueTier="$"|"$$"|"$$$";
export type TenderMapInfo={offer_deadline?:string|null;value_pln?:number|string|null;value_tier?:TenderValueTier|null;value_basis?:"net"|"gross"|null};
export const VALUE_TIER_LEGEND="$ · $$ · $$$ – wielkość przetargu według progów profilu, nie waluta";
export function valueInfo(tender:TenderMapInfo){
  const value=tender.value_pln===null||tender.value_pln===undefined||tender.value_pln===""?NaN:Number(tender.value_pln);
  const valid=Number.isFinite(value)&&value>0;
  const tier=valid&&(tender.value_tier==="$"||tender.value_tier==="$$"||tender.value_tier==="$$$")?tender.value_tier:null;
  const basis=tender.value_basis==="net"?" netto":tender.value_basis==="gross"?" brutto":" (netto/brutto nieustalone)";
  return {tier,label:tier??"Wartość nieznana",amount:valid?new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:0}).format(value)+basis:null};
}
export function mapDeadline(tender:TenderMapInfo,now=Date.now()){
  const timestamp=tender.offer_deadline?Date.parse(tender.offer_deadline):NaN;
  return {date:Number.isFinite(timestamp)?new Date(timestamp).toLocaleString("pl-PL",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Warsaw"}):"Nieustalony",...deadlineInfo(tender.offer_deadline,now)};
}
