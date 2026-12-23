import { FORMAL_FIELDS } from "./decision-brief";
import { classifyTenderIndustries, INDUSTRY_CATALOG, isIndustry, tenderKeywordMatches } from "./industries";

/** A bounded evidence score, not a probability of success or an eligibility verdict.
 * Title matches are hints only. Legacy checklist flags mean 'checked', not 'met'.
 * Unassessed criteria produce an interval rather than fictitious zeroes. */
export const FIT_FIELDS={fit_scope:"Zakres odpowiada możliwościom firmy",fit_references:"Firma spełnia warunki kwalifikacji i referencji"} as const;
export type FitField=keyof typeof FIT_FIELDS;
export type FitStatus="match"|"mismatch"|"unknown";
type FitInput={title:string;formal_checklist?:unknown;location:{bucket:"inside"|"outside"|"borderline"|"mixed"|"unknown";label:string};locationVerified:boolean;reviewStale?:boolean;industries:readonly string[];keywords:readonly string[]};
type Criterion={id:"location"|FitField;label:string;weight:number;status:FitStatus;explanation:string};
function record(value:unknown):Record<string,unknown>{return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};}
export function fitChoice(checklist:unknown,key:FitField):string{const v=record(checklist)[key];return v===true?"yes":v===false?"no":"";}
export function fitChecklistPatch(form:Pick<FormData,"get">){
 return Object.fromEntries((Object.keys(FIT_FIELDS) as FitField[]).flatMap(key=>{const value=form.get(key);return value==="yes"?[[key,true]]:value==="no"?[[key,false]]:[]}));
}
export function tenderFit(input:FitInput){
 const checklist=record(input.formal_checklist);
 const formalChecked=Object.keys(FORMAL_FIELDS).filter(key=>checklist[key]===true).length;
 const recognized=classifyTenderIndustries({title:input.title});
 const configured=input.industries.filter(isIndustry);
 const matching=recognized.filter(industry=>configured.includes(industry));
 const keywordMatch=tenderKeywordMatches(input.title,input.keywords);
 const locationStatus:FitStatus=input.locationVerified&&input.location.bucket==="inside"?"match":input.locationVerified&&input.location.bucket==="outside"?"mismatch":"unknown";
 const criteria:Criterion[]=[{id:"location",label:"Zasięg robót",weight:40,status:locationStatus,explanation:locationStatus==="unknown"?`Nie ma rozstrzygającej, potwierdzonej odległości od środka profilu. ${input.locationVerified?input.location.label:"Zweryfikuj źródło miejsca robót."}`:input.location.label}];
 const descriptions:Record<FitField,string>={fit_scope:"Potwierdź zgodność zakresu i możliwości wykonawczych na podstawie dokumentacji. Sama nazwa ani zaznaczenie sprawdzenia zakresu nie wystarcza.",fit_references:"Potwierdź referencje, kwalifikacje i dostępność wymaganej kadry. Samo odnotowanie sprawdzenia warunków nie oznacza ich spełnienia."};
 for(const field of Object.keys(FIT_FIELDS) as FitField[]){const value=input.reviewStale?undefined:checklist[field];criteria.push({id:field,label:FIT_FIELDS[field],weight:30,status:value===true?"match":value===false?"mismatch":"unknown",explanation:value===true?"Potwierdzono ręcznie w karcie postępowania.":value===false?"Ręcznie odnotowano brak dopasowania w karcie postępowania.":input.reviewStale?"Oczekują nierozliczone wyjaśnienia zamawiającego; potwierdź zgodność po zmianie dokumentacji.":descriptions[field]});}
 const lower=criteria.reduce((sum,c)=>sum+(c.status==="match"?c.weight:0),0);
 const unknownWeight=criteria.reduce((sum,c)=>sum+(c.status==="unknown"?c.weight:0),0);
 const coverage=100-unknownWeight,upper=lower+unknownWeight;
 return {lower,upper,coverage,score:unknownWeight===0?lower:null,assessed:criteria.filter(c=>c.status!=="unknown").length,criteria,formalChecked,formalTotal:Object.keys(FORMAL_FIELDS).length,
  titleHints:recognized.map(industry=>INDUSTRY_CATALOG[industry]),matchingHints:matching.map(industry=>INDUSTRY_CATALOG[industry]),keywordMatch};
}
