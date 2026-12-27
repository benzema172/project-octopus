import {deadlineTimestamp} from "../../lib/tenders/offer-review";
import {classifyTenderValue,positivePln,type TenderValue} from "../../lib/tenders/value";
import {classifyPlannedValue,type PlannedTenderValue} from "../../lib/tenders/planned-value";
import {readQualificationMatrix,type MatrixField} from "../../lib/tenders/qualification-matrix";
import {tenderMapSites,worksiteSummary,type TenderCoordinates,type Phase} from "./tender-loop-view";
export type CompareCandidate={id:string;title:string;status:Phase;reference?:string|null;buyer?:string|null;source?:string|null;source_url?:string|null;procedure_url?:string|null;offer_deadline?:string|null;questions_deadline?:string|null;site_visit_at?:string|null;wadium?:number|string|null;formal_checklist?:unknown;updated_at?:string|null}&TenderCoordinates&TenderValue&PlannedTenderValue;
export type ComparableValue={domain:string;value:string}|null;
export type CompareState="same"|"different"|"incomplete"|"incomparable";
export function compareState(values:readonly ComparableValue[]):CompareState{
 if(values.length<2||values.some(v=>!v))return "incomplete";
 const known=values as Exclude<ComparableValue,null>[];if(new Set(known.map(v=>v.domain)).size!==1)return "incomparable";
 return new Set(known.map(v=>v.value)).size===1?"same":"different";
}
export const compareText=(raw:unknown,domain:string):ComparableValue=>typeof raw==="string"&&raw.trim()?{domain,value:raw.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL")}:null;
export const compareInstant=(date:string|null|undefined):ComparableValue=>{const at=deadlineTimestamp(date);return at===null?null:{domain:"instant",value:String(at)}};
export function compareAmount(row:CompareCandidate):ComparableValue{
 const amount=positivePln(row.value_pln);if(classifyTenderValue(row)&&amount!==null)return {domain:"price:"+row.value_basis+":"+row.value_kind,value:String(Math.round(amount*100))};
 const planned=positivePln(row.planned_value_pln);if(classifyPlannedValue(row)&&planned!==null)return {domain:"planned:net",value:String(Math.round(planned*100))};return null;
}
export function compareWadium(row:CompareCandidate):ComparableValue{
 const n=positivePln(row.wadium);return n===null?null:{domain:"wadium:PLN",value:String(Math.round(n*100))};
}
export function compareWorksite(row:CompareCandidate):ComparableValue{
 const summary=worksiteSummary(row),sites=tenderMapSites(row);
 if(!sites.length||summary&&!summary.complete||!summary&&(!row.work_location?.trim()||row.location_review_status!=="located"))return null;
 return {domain:summary?"verified-site-set":"located-record",value:JSON.stringify(sites.map(p=>[p.simc??null,compareText(p.label,"name")?.value,p.latitude,p.longitude,p.location_accuracy_km??null]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))};
}
export function compareRequirement(row:CompareCandidate,key:MatrixField):ComparableValue{
 const r=readQualificationMatrix(row.formal_checklist).rows[key];if(!r.requirement||!r.source)return null;
 // Identical wording is not necessarily identical legal scope: keep different source references visible.
 const exact=(value:string)=>value.normalize("NFC").trim().replace(/\s+/gu," ");
 return {domain:"recorded-requirement",value:JSON.stringify([exact(r.requirement),exact(r.source)])};
}
export function compareSource(row:CompareCandidate):ComparableValue{
 try{const u=new URL(row.procedure_url??row.source_url??"");if(!["http:","https:"].includes(u.protocol)||u.username||u.password)return null;return {domain:"source-url",value:u.href};}catch{return null;}
}
