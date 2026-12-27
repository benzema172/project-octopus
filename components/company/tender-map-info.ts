import {deadlineInfo} from "../../lib/tenders/offer-review";
export type TenderValueTier="$"|"$$"|"$$$";
export type TenderMapInfo={offer_deadline?:string|null;value_pln?:number|string|null;value_tier?:TenderValueTier|null;value_basis?:"net"|"gross"|null;planned_value_pln?:number|string|null;planned_value_tier?:TenderValueTier|null;candidate_plan_pln?:number|null;candidate_plan_tier?:TenderValueTier|null};
export const VALUE_TIER_LEGEND="$ · $$ · $$$ – wielkość według progów profilu, nie waluta. ~ przed symbolem oznacza wyłącznie orientacyjną kwotę z planu";
export function valueInfo(tender:TenderMapInfo){
  const value=tender.value_pln===null||tender.value_pln===undefined||tender.value_pln===""?NaN:Number(tender.value_pln);
  const valid=Number.isFinite(value)&&value>0;
  const tier=valid&&(tender.value_tier==="$"||tender.value_tier==="$$"||tender.value_tier==="$$$")?tender.value_tier:null;
  const basis=tender.value_basis==="net"?" netto":tender.value_basis==="gross"?" brutto":" (netto/brutto nieustalone)";
  if(valid)return {tier,label:tier??"Wartość nieznana",marker:tier,planned:false,amount:new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:0}).format(value)+basis};
  const planned=Number(tender.planned_value_pln),pt=tender.planned_value_tier;
  if((tender.value_pln===null||tender.value_pln===undefined||tender.value_pln==="")&&Number.isFinite(planned)&&planned>0&&(pt==="$"||pt==="$$"||pt==="$$$"))return {tier:pt,label:`~${pt} · plan`,marker:`~${pt}`,planned:true,amount:new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:0}).format(planned)+" netto · orientacyjna wartość z planu, nie budżet ani oferta"};
  const candidate=tender.candidate_plan_pln,ct=tender.candidate_plan_tier;
  if((tender.value_pln===null||tender.value_pln===undefined||tender.value_pln==="")&&tender.planned_value_pln==null&&typeof candidate==="number"&&Number.isFinite(candidate)&&candidate>0&&(ct==="$"||ct==="$$"||ct==="$$$"))return {tier:ct,label:`~${ct} · plan do sprawdzenia`,marker:`~${ct}`,planned:true,amount:new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:0}).format(candidate)+" netto · odczytana pozycja planu, zakres do potwierdzenia (nie budżet ani oferta)"};
  return {tier:null,label:"Wartość nieznana",marker:null,planned:false,amount:null};
}
export function mapDeadline(tender:TenderMapInfo,now=Date.now()){
  const timestamp=tender.offer_deadline?Date.parse(tender.offer_deadline):NaN;
  return {date:Number.isFinite(timestamp)?new Date(timestamp).toLocaleString("pl-PL",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Warsaw"}):"Nieustalony",...deadlineInfo(tender.offer_deadline,now)};
}
