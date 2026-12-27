import {deadlineTimestamp} from "./offer-review";
const inputDateFormat=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
export function localDate(value?:string|null){const at=deadlineTimestamp(value);return at!==null?inputDateFormat.format(new Date(at)).replace(" ","T"):"";}
export function dateForApi(value:string){
 if(!value)return null;const nominal=deadlineTimestamp(value+":00Z");if(nominal===null)throw new Error("Nieprawidłowa data lub godzina.");
 // Warsaw contemporary tender windows use CET/CEST; reject DST gaps and overlaps.
 const matched=[1,2].map(h=>new Date(nominal-h*3600000)).filter(date=>localDate(date.toISOString())===value);
 if(!matched.length)throw new Error("Ta godzina nie istnieje w strefie Europe/Warsaw.");
 if(matched.length>1)throw new Error("Godzina jest niejednoznaczna z powodu zmiany czasu. Zapisz termin poza powtarzaną godziną lub wpisz go w notatce do potwierdzenia.");
 return matched[0].toISOString();
}
const fields=["offer_deadline","questions_deadline","site_visit_at"] as const;
type Field=typeof fields[number];
export function deadlineFormPatch(prior:Partial<Record<Field,string|null>>|null|undefined,read:(key:Field)=>string):Partial<Record<Field,string|null>>{
 const patch:Partial<Record<Field,string|null>>={};
 for(const key of fields){const value=read(key);if(prior&&value===localDate(prior[key]))continue;patch[key]=dateForApi(value);}
 return patch;
}
