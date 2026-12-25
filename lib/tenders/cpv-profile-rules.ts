import {normalizeCpvFilter,normalizeOriginalCpv} from "./saved-filters";
export type RuleMode="and"|"or";
export type CpvGroup={label:string;codes:string[]};
export type ProfileRules={scopeMode:RuleMode;keywordMode:RuleMode;cpvMode:RuleMode;groups:CpvGroup[];excludeCpv:string[];excludeKeywords:string[]};
export const emptyProfileRules:ProfileRules={scopeMode:"and",keywordMode:"or",cpvMode:"or",groups:[],excludeCpv:[],excludeKeywords:[]};
export type CpvNode=[string,string,string];
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const mode=(x:unknown):x is RuleMode=>x==="and"||x==="or";
export const foldScope=(s:string)=>s.toLocaleLowerCase("pl").replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"").replace(/[^a-z0-9]+/gu," ").trim();
const validText=(x:unknown,max:number):x is string=>typeof x==="string"&&x.length<=max&&!/[\u0000-\u001f\u007f]/u.test(x)&&Boolean(foldScope(x));
function codes(raw:unknown,max:number):string[]|null{
 if(!Array.isArray(raw)||raw.length>max)return null;
 const normalized=raw.map(normalizeCpvFilter);if(normalized.some(v=>!v||v==="unknown")||new Set(normalized).size!==normalized.length)return null;
 return normalized as string[];
}
export function parseProfileRules(raw:unknown):ProfileRules|null{
 if(!object(raw)||Object.keys(raw).some(k=>!["scopeMode","keywordMode","cpvMode","groups","excludeCpv","excludeKeywords"].includes(k))||!mode(raw.scopeMode)||!mode(raw.keywordMode)||!mode(raw.cpvMode)||!Array.isArray(raw.groups)||raw.groups.length>4||!Array.isArray(raw.excludeKeywords)||raw.excludeKeywords.length>6||!raw.excludeKeywords.every(k=>validText(k,60))||new Set(raw.excludeKeywords.map(foldScope)).size!==raw.excludeKeywords.length)return null;
 const groups:CpvGroup[]=[];
 for(const row of raw.groups){if(!object(row)||Object.keys(row).some(k=>!["label","codes"].includes(k))||!validText(row.label,40))return null;const c=codes(row.codes,8);if(!c?.length)return null;groups.push({label:row.label.trim(),codes:c});}
 const excluded=codes(raw.excludeCpv,8);if(!excluded||new Set(groups.map(g=>foldScope(g.label))).size!==groups.length)return null;
 return {scopeMode:raw.scopeMode,keywordMode:raw.keywordMode,cpvMode:raw.cpvMode,groups,excludeCpv:excluded,excludeKeywords:raw.excludeKeywords.map(k=>k.trim())};
}
const has=(list:string[],prefix:string)=>list.some(code=>code.startsWith(prefix));
export function verifiedProfileCodes(raw:unknown,source:unknown,revision:unknown):string[]|null{
 return (source==="bzp"||source==="ted")&&revision===null?normalizeOriginalCpv(raw):null;
}
export function evaluateProfileScope(r:ProfileRules,title:string,titleIndustry:boolean,keywords:string[],known:string[]|null):{result:"match"|"excluded"|"unknown"|"no_match";matchedCodes:string[];reason:string}{
 const folded=foldScope(title),hasPhrase=(term:string)=>(" "+folded+" ").includes(" "+foldScope(term)+" ");
 if(r.excludeKeywords.some(hasPhrase))return {result:"excluded",matchedCodes:[],reason:"Wykluczenie frazy w tytule"};
 const titleMatch=titleIndustry&&(!keywords.length||(r.keywordMode==="and"?keywords.every(hasPhrase):keywords.some(hasPhrase)));
 const cpvActive=r.groups.length>0,excludedKnown=known&&r.excludeCpv.some(c=>has(known,c));
 if(excludedKnown)return {result:"excluded",matchedCodes:[],reason:"Wykluczenie kodu CPV"};
 const matches=known?r.groups.map(g=>g.codes.some(c=>has(known,c))):[];
 const cpvMatch=known?Boolean(cpvActive&&(r.cpvMode==="and"?matches.every(Boolean):matches.some(Boolean))):false;
 const eligible=cpvActive?(r.scopeMode==="or"?titleMatch||cpvMatch:titleMatch&&cpvMatch):titleMatch;
 if(!known&&(r.excludeCpv.length>0&&(eligible||cpvActive&&(r.scopeMode==="or"||titleMatch))||cpvActive&&!eligible&&(r.scopeMode==="or"||titleMatch)))return {result:"unknown",matchedCodes:[],reason:"Brak aktualnego dowodu CPV"};
 if(!eligible)return {result:"no_match",matchedCodes:[],reason:"Poza regułą"};
 return {result:"match",matchedCodes:cpvMatch&&known?known.filter(c=>r.groups.some(g=>g.codes.some(x=>c.startsWith(x)))):[],reason:cpvMatch?(titleMatch?"Tytuł i CPV":"CPV z ogłoszenia"):"Tytuł (nie dowód CPV)"};
}
export function parseCpvNodes(raw:unknown,division:string|null):CpvNode[]|null{
 if(!Array.isArray(raw)||raw.length>1000||raw.some(row=>!Array.isArray(row)||row.length!==3||typeof row[0]!=="string"||!/^\d{8}$/.test(row[0])||typeof row[1]!=="string"||!row[1].trim()||row[1].length>500||typeof row[2]!=="string"||!(row[2]===""||/^\d{8}$/.test(row[2]))||(division!==null&&!row[0].startsWith(division))))return null;
 const rows=raw as CpvNode[];return new Set(rows.map(r=>r[0])).size===rows.length?rows:null;
}
/** An explicit numeric branch, never silently turns an exact code into a prefix. */
export const branchPrefix=(code:string)=>/^[0-9]{8}$/.test(code)?code.replace(/0+$/,"").padEnd(2,"0"):"";
