import {classifyTenderIndustries,INDUSTRY_CATALOG} from "./industries";
import {evaluateProfileScope,foldScope,verifiedProfileCodes} from "./cpv-profile-rules";
import {canTransitionTender,tenderStatuses,type TenderStatus} from "./policy";
import type {PersonalProfile} from "./personal-profiles";
import {DECISION_HISTORY_LIMIT,type DecisionRecord} from "./decision-learning";

export type QualityCase={id:string;title:string;status:string;source:unknown;original_cpv_codes:unknown;source_revision_published_at:unknown};
export type QualityDecision={eventId:string;id:string;title:string;at:string;kind:"accepted"|"rejected";codes:string[]|null};
export type QualityHistory={asOf:string;rows:QualityDecision[];events:number;omitted:number;truncated:boolean};
const phase=(s:string):s is TenderStatus=>(tenderStatuses as readonly string[]).includes(s);
const positive=(s:string)=>["formal","detailed","priced","submitted"].includes(s);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
/** Current case evidence, not a reconstruction of past rule membership.
 * Only actual transitions by the authenticated actor, never inferred decisions. */
export function qualityHistory(cases:QualityCase[],events:DecisionRecord[],now:Date):QualityHistory{
 const byId=new Map(cases.map(c=>[c.id,c])),seen=new Set<string>(),rows:QualityDecision[]=[];
 const truncated=events.length>DECISION_HISTORY_LIMIT;
 const sorted=events.slice(0,DECISION_HISTORY_LIMIT).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id));
 let omitted=0;
 for(const d of sorted){
  if(d.from_status===d.to_status||seen.has(d.tender_id))continue;
  seen.add(d.tender_id);
  const c=byId.get(d.tender_id),at=Date.parse(d.created_at);
  if(!c||!uuid.test(d.id)||!uuid.test(c.id)||typeof c.title!=="string"||!c.title.trim()||c.title.length>1000||!Number.isFinite(at)||at>now.valueOf()||!phase(d.from_status)||!phase(d.to_status)||!canTransitionTender(d.from_status,d.to_status)||c.status!==d.to_status||
   truncated&&at===Date.parse(events[DECISION_HISTORY_LIMIT].created_at)||
   sorted.some(x=>x.tender_id===d.tender_id&&x.id!==d.id&&x.from_status!==x.to_status&&Date.parse(x.created_at)===at&&(x.to_status!==d.to_status||x.from_status!==d.from_status))){omitted++;continue;}
  const kind=positive(d.to_status)?"accepted":d.to_status==="rejected"?"rejected":null;
  if(!kind){omitted++;continue;}
  rows.push({eventId:d.id,id:c.id,title:c.title,at:new Date(at).toISOString(),kind,codes:verifiedProfileCodes(c.original_cpv_codes,c.source,c.source_revision_published_at)});
 }
 return {asOf:now.toISOString(),rows,events:Math.min(events.length,DECISION_HISTORY_LIMIT),omitted,truncated};
}
export const DECISION_REASONS={scope:"Zakres robót",distance:"Odległość / logistyka",deadline:"Termin lub zasoby",formal:"Warunki formalne",price:"Cena / rentowność",experience:"Doświadczenie / referencje",other:"Inny powód"} as const;
export type DecisionReason=keyof typeof DECISION_REASONS;
export type ReasonMap=Record<string,DecisionReason>;
export function parseQualityReasons(raw:unknown):ReasonMap{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return {};
 return Object.fromEntries(Object.entries(raw).filter(([id,v])=>uuid.test(id)&&typeof v==="string"&&Object.hasOwn(DECISION_REASONS,v)).slice(0,DECISION_HISTORY_LIMIT)) as ReasonMap;
}
type Result="match"|"no_match"|"unknown"|"excluded";
type Metric={key:string;label:string;accepted:number;rejected:number;unknown:number;excluded:number;outside:number;reasons:Partial<Record<DecisionReason|"unrecorded",number>>};
type Evaluation={decision:QualityDecision;result:Result;why:string};
const fresh=(key:string,label:string):Metric=>({key,label,accepted:0,rejected:0,unknown:0,excluded:0,outside:0,reasons:{}});
function increment(m:Metric,result:Result,d:QualityDecision,reasons:ReasonMap){
 if(result==="match"){m[d.kind]++;const reason=reasons[d.eventId]??"unrecorded";m.reasons[reason]=(m.reasons[reason]??0)+1;}
 else if(result==="unknown")m.unknown++;
 else if(result==="excluded")m.excluded++;
 else m.outside++;
}
const legacyFold=(x:string)=>x.toLocaleLowerCase("pl").replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"").replace(/\s+/gu," ").trim();
export function profileQuality(profile:PersonalProfile,history:QualityHistory,reasons:ReasonMap={}){
 const total=fresh("profile","Cały profil"),metrics:Metric[]=[...profile.industries.map(i=>fresh("industry:"+i,INDUSTRY_CATALOG[i])),...profile.keywords.map((k,i)=>fresh("phrase:"+i,"Fraza: "+k)),...(profile.rules?.groups??[]).map((g,i)=>fresh("group:"+i,"Grupa CPV: "+g.label)),...(profile.rules?.excludeKeywords??[]).map((k,i)=>fresh("exclude-phrase:"+i,"Wykluczenie: "+k)),...(profile.rules?.excludeCpv??[]).map((c,i)=>fresh("exclude-code:"+i,"Wykluczenie CPV: "+c))];
 const vals:Evaluation[]=[];
 const count=(key:string,r:Result,d:QualityDecision)=>increment(metrics.find(m=>m.key===key)!,r,d,reasons);
 for(const d of history.rows){
  const industries=classifyTenderIndustries({title:d.title}),industry=industries.some(i=>profile.industries.includes(i));
  const phrase=(k:string)=>profile.rules?(" "+foldScope(d.title)+" ").includes(" "+foldScope(k)+" "):legacyFold(d.title).includes(legacyFold(k));
  const code=(prefix:string)=>d.codes===null?null:d.codes.some(c=>c.startsWith(prefix));
  const result=profile.rules?evaluateProfileScope(profile.rules,d.title,industry,profile.keywords,d.codes):{result:industry&&(!profile.keywords.length||profile.keywords.some(phrase))?"match" as const:"no_match" as const,reason:industry&&(!profile.keywords.length||profile.keywords.some(phrase))?"Branża i frazy tytułu":"Poza regułą tytułu"};
  vals.push({decision:d,result:result.result,why:result.reason});increment(total,result.result,d,reasons);
  for(const i of profile.industries)count("industry:"+i,industries.includes(i)?"match":"no_match",d);
  profile.keywords.forEach((k,i)=>count("phrase:"+i,phrase(k)?"match":"no_match",d));
  profile.rules?.groups.forEach((g,i)=>count("group:"+i,d.codes===null?"unknown":g.codes.some(c=>code(c))?"match":"no_match",d));
  // An exclusion independently fires on the evidence; show acceptance/rejection
  // of these hit cases too, not the combined profile's exclusion reason.
  profile.rules?.excludeKeywords.forEach((k,i)=>count("exclude-phrase:"+i,phrase(k)?"match":"no_match",d));
  profile.rules?.excludeCpv.forEach((c,i)=>count("exclude-code:"+i,d.codes===null?"unknown":code(c)?"match":"no_match",d));
 }
 return {total,metrics,decisions:vals};
}
