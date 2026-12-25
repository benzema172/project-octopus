import {parseProfileRules,evaluateProfileScope,verifiedProfileCodes,type ProfileRules} from "./cpv-profile-rules";
import {classifyTenderIndustries,isTenderIndustry,type TenderIndustry} from "./industries";
export const MAX_PERSONAL_PROFILES=8, PROFILE_PREVIEW_LIMIT=250;
export type PersonalProfile={id:string;name:string;industries:TenderIndustry[];keywords:string[];rules?:ProfileRules};
export type PersonalProfileState={revision:number;profiles:PersonalProfile[]};
export type ProfileCandidate={id:string;title:string;work_location:string|null;offer_deadline:string;status:string;location_bucket:string;matchedCodes?:string[];reason?:string};
export type ProfileMatch={id:string;matches:ProfileCandidate[];matchedCount:number;unknownCount?:number;excludedCount?:number};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const textOk=(s:unknown,n:number):s is string=>typeof s==="string"&&s.trim().length>0&&s.length<=n&&!/[\u0000-\u001f\u007f]/u.test(s);
const fold=(s:string)=>s.toLocaleLowerCase("pl").replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"").replace(/\s+/gu," ").trim();
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const distinct=(s:readonly string[])=>new Set(s.map(fold)).size===s.length;
export function parsePersonalProfiles(raw:unknown):PersonalProfile[]|null{
 if(!Array.isArray(raw)||raw.length>MAX_PERSONAL_PROFILES)return null;
 const result:PersonalProfile[]=[];
 for(const p of raw){
  if(!obj(p)||Object.keys(p).some(k=>!["id","name","industries","keywords","rules"].includes(k))||typeof p.id!=="string"||!uuid.test(p.id)||!textOk(p.name,60)||!Array.isArray(p.industries)||!p.industries.length||p.industries.length>8||!p.industries.every(isTenderIndustry)||new Set(p.industries).size!==p.industries.length||!Array.isArray(p.keywords)||p.keywords.length>12||!p.keywords.every(k=>textOk(k,80))||!distinct(p.keywords))return null;
  const rules=p.rules===undefined?undefined:parseProfileRules(p.rules);if(rules===null)return null;
  result.push({id:p.id.toLowerCase(),name:p.name.trim(),industries:p.industries,keywords:p.keywords.map(k=>k.trim()),...(rules?{rules}:{})});
 }
 if(new Set(result.map(p=>p.id)).size!==result.length||!distinct(result.map(p=>p.name)))return null;
 return result;
}
export function parsePersonalProfileState(raw:unknown):PersonalProfileState|null{
 if(!obj(raw)||!Number.isInteger(raw.revision)||Number(raw.revision)<0||Number(raw.revision)>2147483647)return null;
 const profiles=parsePersonalProfiles(raw.profiles);return profiles?{revision:Number(raw.revision),profiles}:null;
}
/** Title evidence only. No expansion of scanner scope, no provider request, and
 * the result says only which checked cases match local rules, not qualification. */
export function personalProfileMatches(profiles:PersonalProfile[],raw:unknown,now:Date):{checked:number;matches:ProfileMatch[]}{
 if(!Array.isArray(raw))throw Error("Nie udało się potwierdzić podglądu.");
 const rows=raw.slice(0,PROFILE_PREVIEW_LIMIT).map(v=>{
  if(!obj(v)||typeof v.id!=="string"||!uuid.test(v.id)||!textOk(v.title,1000)||typeof v.status!=="string"||!["inside","borderline","mixed"].includes(String(v.location_bucket))||!textOk(v.offer_deadline,50)||!Number.isFinite(Date.parse(v.offer_deadline))||Date.parse(v.offer_deadline)<=now.valueOf()||["archived","rejected"].includes(v.status))throw Error("Nieprawidłowy rekord podglądu.");
  return {id:v.id,title:v.title,work_location:typeof v.work_location==="string"?v.work_location.slice(0,250):null,offer_deadline:v.offer_deadline,status:v.status,location_bucket:String(v.location_bucket),codes:verifiedProfileCodes(v.original_cpv_codes,v.source,v.source_revision_published_at)};
 });
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error("Powtórzony rekord podglądu.");
 return {checked:rows.length,matches:profiles.map(p=>{
  let unknownCount=0,excludedCount=0;const matching:ProfileCandidate[]=[];
  for(const {codes,...r} of rows){const industry=classifyTenderIndustries({title:r.title}).some(i=>p.industries.includes(i));
   if(!p.rules){if(industry&&(!p.keywords.length||p.keywords.some(k=>fold(r.title).includes(fold(k)))))matching.push(r);continue;}
   const e=evaluateProfileScope(p.rules,r.title,industry,p.keywords,codes);if(e.result==="unknown")unknownCount++;if(e.result==="excluded")excludedCount++;if(e.result==="match")matching.push({...r,matchedCodes:e.matchedCodes,reason:e.reason});
  }
  return {id:p.id,matchedCount:matching.length,matches:matching.sort((a,b)=>Date.parse(a.offer_deadline)-Date.parse(b.offer_deadline)||a.id.localeCompare(b.id)).slice(0,20),...(p.rules?{unknownCount,excludedCount}:{})};
 })};
}
