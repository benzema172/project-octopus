export const offerChecks = {
  documents: "Aktualne SWZ, załączniki, odpowiedzi i zmiany",
  qualifications: "Warunki udziału, referencje i partnerzy",
  price: "Cena, zakres, podatki i ostateczna rewizja kosztorysu",
  security: "Wadium i zabezpieczenia, jeśli wymagane",
  signatures: "Dokumenty oferty, podpisy i pełnomocnictwa",
  platform: "Termin, format i wymagania platformy",
} as const;
export type OfferCheck = keyof typeof offerChecks;
export type OfferReview = Record<OfferCheck, {decision:"checked"|"not_applicable"; note:string}>;
export function parseOfferReview(input:unknown):OfferReview|null {
  if(!input||typeof input!=="object"||Array.isArray(input))return null;
  const raw=input as Record<string,unknown>,result={} as OfferReview;
  for(const key of Object.keys(offerChecks) as OfferCheck[]){
    const item=raw[key];
    if(!item||typeof item!=="object"||Array.isArray(item))return null;
    const {decision,note}=item as Record<string,unknown>;
    if(decision!=="checked"&&!(key==="security"&&decision==="not_applicable"))return null;
    if(typeof note!=="string"||!note.trim()||note.trim().length>1000)return null;
    result[key]={decision,note:note.trim()};
  }
  return result;
}
export function deadlineInfo(date:string|null|undefined,now=Date.now()){
  const time=date?Date.parse(date):NaN;
  if(!Number.isFinite(time))return {state:"unknown",label:"Termin nieustalony"} as const;
  const remaining=time-now;
  if(remaining<=0)return {state:"past",label:"Termin minął"} as const;
  if(remaining<86400000)return {state:"urgent",label:`Pozostało ${Math.max(1,Math.ceil(remaining/3600000))} godz.`} as const;
  const days=Math.ceil(remaining/86400000);
  return {state:days<=3?"urgent":"future",label:`Pozostało ${days} dni`} as const;
}
