import {positivePln,VALUE_MAX_PLN,valueThresholds,classifyTenderValue,type TenderValue,type StoredValueThresholds,type ValueTier} from "./value";
export type PlannedTenderValue={
 planned_value_pln?:number|string|null;planned_value_plan_ref?:string|null;planned_value_position?:string|null;
 planned_value_items?:PlannedPlanItem[]|null;planned_value_source_url?:string|null;planned_value_evidence?:string|null;planned_value_recorded_at?:string|null;planned_value_tier?:ValueTier|null;
};
export const EMPTY_PLANNED_VALUE={planned_value_items:null,planned_value_pln:null,planned_value_plan_ref:null,planned_value_position:null,planned_value_source_url:null,planned_value_evidence:null,planned_value_recorded_at:null} as const;
export const PLANNED_VALUE_FIELDS="planned_value_pln,planned_value_plan_ref,planned_value_position,planned_value_source_url,planned_value_evidence,planned_value_recorded_at,planned_value_items";
const refPattern=/^\d{4}\/BZP \d{8}\/(?:0[1-9]|[1-9][0-9])\/P$/;
const positionPattern=/^[12]\.[123]\.[1-9]\d{0,3}$/;
const title=(x:unknown)=>typeof x==="string"?x.replace(/\s+/gu," ").trim().replace(/^[„"“]+|[”"“]+$/gu,"").trim():"";
const prefix="https://ezamowienia.gov.pl/mo-board/api/v1/Board/GetTenderPlanFile?";
export function officialPlanUrl(value:unknown,ref:unknown):string|null{
 if(typeof value!=="string"||value.length>500||typeof ref!=="string"||!refPattern.test(ref))return null;
 try{
  const u=new URL(value);
  if(u.protocol!=="https:"||u.hostname!=="ezamowienia.gov.pl"||u.username||u.password||u.port||u.pathname!=="/mo-board/api/v1/Board/GetTenderPlanFile"||[...u.searchParams.keys()].length!==1||u.searchParams.get("bzpNoticeNumber")!==ref||u.hash&&!/^#page=[1-9]\d{0,3}$/.test(u.hash))return null;
  return prefix+new URLSearchParams({bzpNoticeNumber:ref}).toString()+u.hash;
 }catch{return null;}
}
type CaseEvidence={title?:unknown;source?:unknown;external_id?:unknown;worksite_set?:unknown;location_review_status?:unknown};
const allowed=(t:CaseEvidence)=>t.source==="bzp"&&typeof t.external_id==="string"&&/^\d{4}\/BZP \d{8}\/01$/.test(t.external_id)&&!t.worksite_set&&!["multi_site","area"].includes(String(t.location_review_status));
export type PlannedPlanItem={position:string;amount_pln:number;plan_title:string;notice_title:string;source_url:string;evidence:string};
type MultiPlanInput={amount_pln:number;plan_ref:string;position:string;source_url:string;evidence:string;notice_plan_ref:string;notice_plan_title:string;notice_plan_positions:string[];items:PlannedPlanItem[];confirmed:true;whole_scope:true;single_position:false;no_overlap:true};
export type SinglePlanInput={amount_pln:number;plan_ref:string;position:string;source_url:string;evidence:string;plan_title:string;notice_plan_ref:string;notice_plan_position:string;notice_plan_title:string;confirmed:true;whole_scope:true;single_position:true};
export type PlannedValueInput=SinglePlanInput|MultiPlanInput;
function parsePlanItems(raw:unknown,ref:unknown):PlannedPlanItem[]|null{
 if(!Array.isArray(raw)||raw.length<2||raw.length>12)return null;
 const items:PlannedPlanItem[]=[];const positions=new Set<string>();
 for(const val of raw){
  if(!val||typeof val!=="object"||Array.isArray(val))return null;
  const x=val as Record<string,unknown>,position=x.position,amount=positivePln(x.amount_pln),source=officialPlanUrl(x.source_url,ref),planTitle=title(x.plan_title),noticeTitle=title(x.notice_title),evidence=typeof x.evidence==="string"?x.evidence.trim():"";
  if(typeof position!=="string"||!positionPattern.test(position)||positions.has(position)||amount===null||!source||!planTitle||planTitle.length>350||planTitle!==noticeTitle||!evidence||evidence.length>300)return null;
  positions.add(position);items.push({position,amount_pln:amount,plan_title:planTitle,notice_title:noticeTitle,source_url:source,evidence});
 }
 return items;
}
export function parsePlannedValue(raw:unknown,tender:CaseEvidence):PlannedValueInput|null{
 if(!allowed(tender)||!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const x=raw as Record<string,unknown>,amount=positivePln(x.amount_pln),source=officialPlanUrl(x.source_url,x.plan_ref),p=typeof x.position==="string"&&positionPattern.test(x.position);
 if(x.single_position===false){
  const items=parsePlanItems(x.items,x.plan_ref),caseTitle=title(tender.title),noticeTitle=title(x.notice_plan_title),scope=typeof x.evidence==="string"?x.evidence.trim():"";
  const ids=x.notice_plan_positions;
  if(!items||!Array.isArray(ids)||ids.length!==items.length||new Set(ids).size!==ids.length||!items.every(item=>ids.includes(item.position))||x.plan_ref!==x.notice_plan_ref||!caseTitle||caseTitle.length>350||caseTitle!==noticeTitle||x.whole_scope!==true||x.confirmed!==true||x.no_overlap!==true||!scope||scope.length>1000)return null;
  const total=items.reduce((sum,item)=>sum+Math.round(item.amount_pln*100),0)/100;
  if(total>VALUE_MAX_PLN)return null;
  return {amount_pln:total,plan_ref:x.plan_ref as string,position:items[0].position,source_url:items[0].source_url,evidence:scope,notice_plan_ref:x.notice_plan_ref as string,notice_plan_title:noticeTitle,notice_plan_positions:ids as string[],items,confirmed:true,whole_scope:true,single_position:false,no_overlap:true};
 }
 const evidence=typeof x.evidence==="string"?x.evidence.trim():"";
 const caseTitle=title(tender.title),planTitle=title(x.plan_title),noticeTitle=title(x.notice_plan_title);
 if(amount===null||!source||!p||x.plan_ref!==x.notice_plan_ref||x.position!==x.notice_plan_position||!caseTitle||caseTitle.length>350||planTitle!==caseTitle||noticeTitle!==caseTitle||!evidence||evidence.length>1000||x.confirmed!==true||x.whole_scope!==true||x.single_position!==true)return null;
 return {amount_pln:amount,plan_ref:x.plan_ref as string,position:x.position as string,source_url:source,evidence,plan_title:planTitle,notice_plan_ref:x.notice_plan_ref as string,notice_plan_position:x.notice_plan_position as string,notice_plan_title:noticeTitle,confirmed:true,whole_scope:true,single_position:true};
}
/** Separate weaker evidence; NEVER substitute a plan for a current verified
 * or user-entered amount. An explicit value clear also clears planned fields. */
export function classifyPlannedValue(row:TenderValue&PlannedTenderValue&Partial<CaseEvidence>,thresholds?:StoredValueThresholds|null):ValueTier|null{
 if(row.value_pln!=null||classifyTenderValue(row,thresholds)||row.worksite_set||["multi_site","area"].includes(String(row.location_review_status)))return null;
 const n=positivePln(row.planned_value_pln),p=row.planned_value_position;
 if(n===null||!officialPlanUrl(row.planned_value_source_url,row.planned_value_plan_ref)||typeof p!=="string"||!positionPattern.test(p)||typeof row.planned_value_evidence!=="string"||!row.planned_value_evidence.trim()||row.planned_value_evidence.length>1000||!row.planned_value_recorded_at||!Number.isFinite(Date.parse(row.planned_value_recorded_at)))return null;
 if(row.planned_value_items!=null){
  const items=parsePlanItems(row.planned_value_items,row.planned_value_plan_ref);
  if(!items||items[0].position!==p||items[0].source_url!==row.planned_value_source_url||items.reduce((sum,item)=>sum+Math.round(item.amount_pln*100),0)!==Math.round(n*100))return null;
 }
 const t=valueThresholds(thresholds);
 return n<=t.value_low_max_pln?"$":n<=t.value_mid_max_pln?"$$":"$$$";
}
export const withPlannedValueTier=<T extends TenderValue&PlannedTenderValue&Partial<CaseEvidence>>(row:T,thresholds?:StoredValueThresholds|null)=>({...row,planned_value_tier:classifyPlannedValue(row,thresholds)});
