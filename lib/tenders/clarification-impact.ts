import type { EstimateRow } from "./estimates";

export type ImpactCandidate={id:string;label:string;reference:string;variants:string[];kind:"position"|"ambiguous_position"|"phrase";evidence:string};
const normalize=(value:string)=>value.normalize("NFKC").toLocaleLowerCase("pl").replace(/[\p{P}\p{S}]+/gu," ").replace(/\s+/gu," ").trim();
const positionPattern=/(?:^|[^\p{L}\p{N}])(?:poz\.?|pozycj(?:a|e|ę|i|ach))\s*(?:nr\.?\s*)?(\d{1,5}(?:[.-]\d{1,5}){0,3})(?!\d|[.-]\d)/giu;
function positions(value:string){return [...new Set([...value.matchAll(positionPattern)].map(m=>m[1]))];}
function safe(s:unknown,max:number){return typeof s==="string"?s.trim().slice(0,max):"";}
export function mapClarificationImpact(excerpt:unknown,rows:readonly unknown[]):{candidates:ImpactCandidate[];matchedCount:number;scannedCount:number;truncated:boolean}{
 const text=safe(excerpt,18000),body=" "+normalize(text)+" ",references=new Set(positions(text));
 // Never guess a generic number, quantities, dates, drawing or question number.
 const valid=rows.slice(0,2000).filter((raw):raw is EstimateRow=>!!raw&&typeof raw==="object"&&typeof(raw as EstimateRow).id==="string"&&typeof(raw as EstimateRow).label==="string");
 const counts=new Map<string,number>();
 const refMap=valid.map(row=>{const ref=positions(safe(row.reference,500));for(const p of ref)counts.set(p,(counts.get(p)??0)+1);return {row,ref};});
 const candidates:ImpactCandidate[]=[];
 for(const {row,ref} of refMap){
  const label=safe(row.label,250),reference=safe(row.reference,300),variants=["boq","design","full"].filter(v=>Array.isArray(row.applies_to)&&row.applies_to.includes(v));
  if(!label||!row.id||!variants.length)continue;
  const exact=ref.filter(p=>references.has(p));
  const phrase=normalize(label),terms=phrase.split(" ");
  const exactPhrase=terms.length>=3&&terms.filter(v=>v.length>=4&&/\p{L}/u.test(v)).length>=2&&phrase.length>=18&&body.includes(" "+phrase+" ");
  if(exact.length)candidates.push({id:row.id,label,reference,variants,kind:exact.some(p=>(counts.get(p)??0)>1)?"ambiguous_position":"position",evidence:exact.map(p=>"poz. "+p).join(", ")});
  else if(exactPhrase)candidates.push({id:row.id,label,reference,variants,kind:"phrase",evidence:label});
 }
 const priority={position:0,ambiguous_position:1,phrase:2};
 candidates.sort((a,b)=>priority[a.kind]-priority[b.kind]);
 return {candidates:candidates.slice(0,30),matchedCount:candidates.length,scannedCount:valid.length,truncated:rows.length>2000||candidates.length>30};
}
export function formatImpactLink(candidate:ImpactCandidate,revision:number):string {
 return ("Rew. "+revision+" · "+candidate.label+(candidate.reference?" · "+candidate.reference:"")+" · ID "+candidate.id).slice(0,400);
}
export function appendImpactLinks(resolution:string,selected:FormDataEntryValue[]):string|null {
 const links=[...new Set(selected.filter((v):v is string=>typeof v==="string"&&v.length>0&&v.length<=400))];
 if(links.length>10)return null;
 const combined=resolution+(links.length?"\nSprawdzone powiązania pozycji (wybór użytkownika, nie zmiana kwot):\n"+links.map(v=>"• "+v).join("\n"):"");
 return combined.length<=3000?combined:null;
}
