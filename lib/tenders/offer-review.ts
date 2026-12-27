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
export type DeadlinePriority="critical"|"near"|"week"|"later"|"past"|"unknown"|"inactive";
const HOUR=3600000,DAY=24*HOUR;
function validCivilDate(y:string,m:string,d:string){const year=Number(y),month=Number(m),day=Number(d);return year>=100&&month>=1&&month<=12&&day>=1&&day<=new Date(Date.UTC(year,month,0)).getUTCDate();}
const deadlineFormatter=new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
// A valid date without an explicit time/zone is not an authoritative instant.
export function deadlineTimestamp(date:string|null|undefined):number|null{
 if(typeof date!=="string")return null;
 const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/.exec(date);
 if(!match)return null;const [,y,m,d,h,min,sec]=match;
 if(!validCivilDate(y,m,d)||Number(h)>23||Number(min)>59||Number(sec??0)>59)return null;
 const at=Date.parse(date);return Number.isFinite(at)?at:null;
}
export function formatTenderDeadline(date:string|null|undefined,unknown="Nie ustalono"):string{
 const at=deadlineTimestamp(date);if(at!==null)return deadlineFormatter.format(at);
 const civil=typeof date==="string"?/^(\d{4})-(\d{2})-(\d{2})$/.exec(date):null;
 if(civil&&validCivilDate(civil[1],civil[2],civil[3]))return civil[3]+"."+civil[2]+"."+civil[1]+" · godzina nieustalona";
 return unknown;
}
export function deadlineInfo(date:string|null|undefined,now=Date.now(),status?:string){
 const time=deadlineTimestamp(date),inactive=status==="submitted"||status==="rejected"||status==="archived";
 if(time===null||!Number.isFinite(now))return {state:"unknown",priority:"unknown",label:"Termin nieustalony"} as const;
 const remaining=time-now;
 if(remaining<=0)return {state:"past",priority:inactive?"inactive":"past",label:"Termin minął"} as const;
 const priority:DeadlinePriority=inactive?"inactive":remaining<=DAY?"critical":remaining<=3*DAY?"near":remaining<=7*DAY?"week":"later";
 const state=remaining<=3*DAY?"urgent":"future";
 const days=Math.ceil(remaining/DAY),label=remaining<=60000?"Mniej niż 1 min":remaining<HOUR?`Pozostało ${Math.ceil(remaining/60000)} min`:remaining<=DAY?`Pozostało ${Math.ceil(remaining/HOUR)} godz.`:`Pozostało ${days} dni`;
 return {state,priority,label:priority==="critical"?"Pilne · "+label:priority==="near"?"Blisko · "+label:label} as const;
}
