import {classifyTenderIndustries,INDUSTRY_CATALOG,TENDER_INDUSTRIES,isIndustry,tenderKeywordMatches,type TenderIndustry} from "./industries";
import {verifiedProfileCodes} from "./cpv-profile-rules";
import {chatDocumentLink} from "./document-chat";
import type {ScopeAgentEvidence,ScopeAgentResult} from "./scope-agent-types";
export type PreferenceInput={title:string;industries:readonly string[];keywords:readonly string[];location:{bucket:"inside"|"outside"|"borderline"|"mixed"|"unknown";label:string};locationVerified:boolean;radiusKm?:number;areaLabel?:string;originalCpvCodes?:unknown;source?:string|null;sourceRevisionPublishedAt?:string|null;sourceUrl?:string|null;scope?:ScopeAgentResult|null;reviewStale?:boolean;scopeState?:"pending"|"ready"|"unavailable"};
type Signal={industry:TenderIndustry;label:string;title:boolean;cpv:boolean;works:number;boq:number;context:number;sourceEvidence:ScopeAgentEvidence[]};
const coarse=new Set(["45000000","45100000","45200000","45300000","45400000","71000000","71200000","71300000"]);
const sourceKinds=(e:ScopeAgentEvidence)=>e.kind==="works"||e.kind==="boq";
type NoticeIndustryInput=Pick<PreferenceInput,"title"|"sourceUrl"|"source"|"sourceRevisionPublishedAt"|"originalCpvCodes">;
function noticeIndustryEvidence(input:NoticeIndustryInput){
 const recognized=classifyTenderIndustries({title:input.title});
 const verified=chatDocumentLink(input.sourceUrl)?verifiedProfileCodes(input.originalCpvCodes,input.source,input.sourceRevisionPublishedAt):null,specific=(verified??[]).filter(code=>!coarse.has(code));
 return {recognized,verified,specific,codes:classifyTenderIndustries({cpv:specific})};
}
/** Original notice CPV can clarify an abbreviated title, but never proves eligibility. */
export function quickIndustryHints(input:NoticeIndustryInput){
 const {recognized,codes}=noticeIndustryEvidence(input);
 return TENDER_INDUSTRIES.flatMap(industry=>{
  const title=recognized.includes(industry),cpv=codes.includes(industry);
  return title||cpv?[{label:INDUSTRY_CATALOG[industry],basis:title?(cpv?"tytuł / CPV":"tytuł"):"CPV"}]:[];
 });
}
export function tenderPreference(input:PreferenceInput){
 const configured=[...new Set(input.industries.filter(isIndustry))];
 const {recognized,verified,specific,codes}=noticeIndustryEvidence(input),scope=input.scope?.evidence??[];
 // Do not turn broad CPV or unlinked excerpts into proof. A context or
 // exclusion signal is explicitly unresolved, not a negative eligibility verdict.
 const positive=scope.filter(e=>sourceKinds(e)&&e.sourceUrl&&chatDocumentLink(e.sourceUrl)),context=scope.filter(e=>e.kind==="restriction"&&e.sourceUrl&&chatDocumentLink(e.sourceUrl));
 const signals:Signal[]=configured.map(industry=>{
  const e=positive.filter(row=>row.industries.includes(industry)),restrictions=context.filter(row=>row.industries.includes(industry));
  return {industry,label:INDUSTRY_CATALOG[industry],title:recognized.includes(industry),cpv:codes.includes(industry),works:e.filter(x=>x.kind==="works").length,boq:e.filter(x=>x.kind==="boq").length,context:restrictions.length,sourceEvidence:[...e.slice(0,2),...restrictions.slice(0,1)]};
 }).filter(s=>s.title||s.cpv||s.works||s.boq||s.context);
 const positiveSignals=signals.filter(s=>s.works+s.boq>0),contextSignals=positiveSignals.filter(s=>s.context>0);
 const titleKeywords=tenderKeywordMatches(input.title,input.keywords),scopeKeywords=positive.some(e=>tenderKeywordMatches(e.quote,input.keywords));
 const matchedLabels=signals.filter(s=>s.title||s.cpv||s.works+s.boq>0).map(s=>s.label);
 const hasTitleOrCode=signals.some(s=>s.title||s.cpv),scopePartial=input.scope?.coverage.partial??true;
 const geography=input.locationVerified?input.location.bucket:"unknown";
 const priority:"outside"|"unconfigured"|"supported"|"review"|"no_signal"=geography==="outside"?"outside":!configured.length&&!input.keywords.length?"unconfigured":positiveSignals.length&&geography==="inside"&&!contextSignals.length&&!scopePartial&&!input.reviewStale?"supported":positiveSignals.length||hasTitleOrCode||titleKeywords||scopeKeywords?"review":"no_signal";
 return {priority,geography,locationLabel:input.location.label,areaLabel:input.areaLabel??null,radiusKm:typeof input.radiusKm==="number"&&Number.isFinite(input.radiusKm)&&input.radiusKm>0?input.radiusKm:null,signals,matchedLabels,cpv:{status:verified===null?"unverified":specific.length===0?"coarse":"verified",codes:specific.slice(0,20),source:verified!==null?chatDocumentLink(input.sourceUrl):null},titleKeywords,scopeKeywords,scopeState:input.scopeState??(input.scope?"ready":"unavailable"),scopePartial,reviewStale:input.reviewStale===true,scopeFound:input.scope?.coverage.found??0,scopeShown:input.scope?.coverage.shown??0,
  outsideProfile:recognized.filter(i=>!configured.includes(i)).map(i=>INDUSTRY_CATALOG[i]),contextSignals:contextSignals.map(s=>s.label)};
}
