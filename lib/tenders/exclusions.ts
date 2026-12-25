/** Personal view rules only. No status mutations, no scanner config. */
export type ExclusionRule={phrase:string;reason:string};
export type ExclusionEntry={id:string;reason:string};
export type ExclusionState={v:1;rules:ExclusionRule[];hidden:ExclusionEntry[];exceptions:string[];history:{at:string;action:string}[]};
export type ExclusionQuery={mode:"visible"|"hidden";phrases:string[];ids:string[];exceptions:string[]};
export const emptyExclusions=():ExclusionState=>({v:1,rules:[],hidden:[],exceptions:[],history:[]});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const safe=(x:unknown,n:number):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=n&&!/[\u0000-\u001f\u007f]/u.test(x);
export const normalizeExclusionPhrase=(x:string)=>x.toLowerCase().replace(/ł/g,"l").normalize("NFD").replace(/\p{M}/gu,"").replace(/[^a-z0-9]+/g," ").trim();
const phraseValid=(x:unknown):x is string=>typeof x==="string"&&x.length>=3&&x.length<=50&&/^[a-z0-9]+(?: [a-z0-9]+)*$/.test(x);
const idsValid=(x:unknown):x is string[]=>Array.isArray(x)&&x.length<=12&&x.every(s=>typeof s==="string"&&uuid.test(s))&&new Set(x).size===x.length;
export function parseExclusionQuery(raw:unknown):ExclusionQuery|null{
 if(!obj(raw)||Object.keys(raw).some(k=>!["mode","phrases","ids","exceptions"].includes(k))||!["visible","hidden"].includes(String(raw.mode))||typeof raw.mode!=="string"||!Array.isArray(raw.phrases)||raw.phrases.length>6||!raw.phrases.every(phraseValid)||new Set(raw.phrases).size!==raw.phrases.length||!idsValid(raw.ids)||!idsValid(raw.exceptions))return null;
 return {mode:raw.mode as ExclusionQuery["mode"],phrases:raw.phrases,ids:raw.ids,exceptions:raw.exceptions};
}
export function parseExclusionState(raw:unknown):ExclusionState|null{
 if(!obj(raw)||raw.v!==1||!Array.isArray(raw.rules)||!Array.isArray(raw.hidden)||!Array.isArray(raw.history)||raw.history.length>40)return null;
 if(raw.rules.some(x=>!obj(x)||!phraseValid(x.phrase)||!safe(x.reason,120))||raw.hidden.some(x=>!obj(x)||typeof x.id!=="string"||!uuid.test(x.id)||!safe(x.reason,120))||raw.history.some(x=>!obj(x)||typeof x.at!=="string"||x.at.length>30||!Number.isFinite(Date.parse(x.at))||!safe(x.action,250)))return null;
 if(!parseExclusionQuery({mode:"visible",phrases:raw.rules.map(x=>x.phrase),ids:raw.hidden.map(x=>x.id),exceptions:raw.exceptions}))return null;
 return {v:1,rules:raw.rules.map(x=>({phrase:x.phrase,reason:x.reason})),hidden:raw.hidden.map(x=>({id:x.id,reason:x.reason})),exceptions:raw.exceptions as string[],history:raw.history.map(x=>({at:x.at,action:x.action}))};
}
export function toExclusionQuery(state:ExclusionState,mode:ExclusionQuery["mode"]):ExclusionQuery|null{
 return state.rules.length||state.hidden.length?{mode,phrases:state.rules.map(r=>r.phrase),ids:state.hidden.map(r=>r.id),exceptions:state.exceptions}:null;
}
export function addExclusionHistory(state:ExclusionState,action:string,now=new Date()):ExclusionState{
 return {...state,history:[{at:now.toISOString(),action:action.slice(0,250)},...state.history].slice(0,40)};
}
export function exclusionReason(state:ExclusionState,key:string|null|undefined){
 if(!key)return null;
 if(key.startsWith("id:"))return state.hidden.find(r=>r.id===key.slice(3))?.reason??null;
 return state.rules.find(r=>r.phrase===key.slice(7))?.reason??null;
}
