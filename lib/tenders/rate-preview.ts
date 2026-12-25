import {directUnitCost,type RateSuggestion} from "./rate-history";
export const RATE_PREVIEW_CASE_LIMIT=60, RATE_PREVIEW_RESULTS=5;
const fields=["material","labor_hours","equipment","transport","disposal","other"] as const;
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const normalized=(x:string)=>x.normalize("NFC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const fold=(x:string)=>normalized(x).normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const unitKey=(x:string)=>fold(x).replace(/^m(?:²|\^2)$/u,"m2").replace(/^m(?:³|\^3)$/u,"m3").replace(/^(szt|kpl|mb|kg|t|h|r-g)\.$/u,"$1");
const good=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
const tokens=(x:string)=>fold(x).match(/[a-z]+\d*|\d+(?:[.,]\d+)?/g)??[];
const spec=(x:string)=>tokens(x).filter(t=>/\d/.test(t)).map(t=>t.replace(",",".")).sort().join("|");
const stop=new Set(["z","ze","na","i","w","we","do","dla","o","pod","po","od","oraz","przy"]);
const stem=(w:string)=>{
 if(/^(uklad|uloz)(anie|enie|a|ywanie|eniu|aniu|ac)?$/.test(w)||/^ukladani|^ulozeni/.test(w))return "ukladanie";
 if(/^kostk/.test(w))return "kostka";
 if(/^brukow/.test(w))return "brukowa";
 if(/^betonow/.test(w))return "betonowa";
 if(/^granitow/.test(w))return "granitowa";
 if(/^nawierzchni/.test(w))return "nawierzchnia";
 if(/^podbudow/.test(w))return "podbudowa";
 if(/^podsyp[ck]/.test(w))return "podsypka";
 if(/^rozbi[oó]r|^demontaz/.test(w))return "rozbiorka";
 if(/^montaz|^montowan/.test(w))return "montaz";
 if(/^wykop/.test(w))return "wykop";
 if(/^zasyp/.test(w))return "zasypka";
 if(/^transport|^przewoz/.test(w))return "transport";
 if(/^wykonani/.test(w))return "wykonanie";
 if(/^material/.test(w))return "material";
 if(/^robocizn/.test(w))return "robocizna";
 if(/^dostaw/.test(w))return "dostawa";
 return w;
};
const vocab=(x:string)=>new Set(tokens(x).filter(t=>!stop.has(t)).map(stem));
const critical=new Set(["rozbiorka","montaz","wykop","zasypka","transport","podbudowa","podsypka","betonowa","granitowa","bez","dostawa","material","robocizna","recznie","mechanicznie"]);
export type RateSimilarity={kind:"exact"|"similar";score:number;shared:string[]};
export function rateSimilarity(label:string,unit:string,other:string,otherUnit:string):RateSimilarity|null{
 if(!unitKey(unit)||unitKey(unit)!==unitKey(otherUnit)||normalized(label).length<3||normalized(other).length<3)return null;
 if(normalized(label)===normalized(other))return {kind:"exact",score:100,shared:[]};
 // Approximate matches never substitute for a technical scope review.
 // Numeric identifiers, sizes and classes (including missing values) must match.
 if(spec(label)!==spec(other))return null;
 const a=vocab(label),b=vocab(other);
 for(const t of critical)if(a.has(t)!==b.has(t))return null;
 const common=[...a].filter(t=>b.has(t)&&!/^\d/.test(t)),union=new Set([...a,...b]);
 if(common.length<2||Math.min(a.size,b.size)<2||!union.size)return null;
 // Sørensen-Dice favours differences in word order and inflection; only high overlap.
 const score=Math.round(200*[...a].filter(t=>b.has(t)).length/(a.size+b.size));
 if(score<80)return null;
 return {kind:"similar",score:Math.min(99,score),shared:common.slice(0,8)};
}
export type RatePreview=RateSuggestion&{similarity:RateSimilarity;quantity:number;direct:number;origin:string;variants:string[]};
type IndexRow={id:string;title:string;revisions:unknown};
export function findRatePreviews(cases:readonly IndexRow[],label:string,unit:string,currentTender:string,now=new Date()){
 const results:RatePreview[]=[];let checkedCases=0,checkedRows=0,invalid=0;
 for(const c of cases.slice(0,RATE_PREVIEW_CASE_LIMIT)){
  if(c.id===currentTender||!Array.isArray(c.revisions)||c.revisions.length!==1){invalid++;continue;}
  const rev=obj(c.revisions[0]),rows=rev.rows,wage=rev.labor_rate;
  if(!Number.isInteger(rev.revision)||Number(rev.revision)<1||typeof rev.created_at!=="string"||!Number.isFinite(Date.parse(rev.created_at))||Date.parse(rev.created_at)>now.valueOf()||!Array.isArray(rows)||rows.length>750||!good(wage)){invalid++;continue;}
  checkedCases++;checkedRows+=rows.length;
  const ids=new Map<string,number>();for(const raw of rows){const r=obj(raw);if(typeof r.id==="string")ids.set(r.id,(ids.get(r.id)??0)+1);}
  for(const raw of rows){
   const r=obj(raw);
   if(typeof r.id!=="string"||ids.get(r.id)!==1||typeof r.label!=="string"||r.label.length>250||typeof r.unit!=="string"||r.unit.length>24||r.pricing_state!=="confirmed"||typeof r.price_reference!=="string"||!r.price_reference.trim()||!good(r.quantity)||r.quantity<=0||!fields.every(k=>good(r[k]))||!fields.some(k=>Number(r[k])>0))continue;
   const similarity=rateSimilarity(label,unit,r.label,r.unit);if(!similarity)continue;
   const rate={...Object.fromEntries(fields.map(k=>[k,r[k]])),tenderId:c.id,tenderTitle:c.title,rowId:r.id,revision:Number(rev.revision),savedAt:rev.created_at,source:r.price_reference.trim().slice(0,500),label:r.label,unit:r.unit,previousLaborRate:wage,documentReference:typeof r.reference==="string"?r.reference.slice(0,250):undefined,documentRevision:typeof r.document_revision==="string"?r.document_revision.slice(0,250):undefined} as RateSuggestion;
   const direct=directUnitCost(rate);if(!Number.isFinite(direct)||direct<=0)continue;
   results.push({...rate,similarity,quantity:r.quantity,direct,origin:["boq","design","added"].includes(String(r.source))?String(r.source):"unknown",variants:Array.isArray(r.applies_to)?r.applies_to.filter((x):x is string=>typeof x==="string"&&["boq","design","full"].includes(x)):[]});
  }
 }
 results.sort((a,b)=>b.similarity.score-a.similarity.score||Date.parse(b.savedAt)-Date.parse(a.savedAt)||a.rowId.localeCompare(b.rowId));
 return {matches:results.slice(0,RATE_PREVIEW_RESULTS),matched:results.length,checkedCases,checkedRows,invalid};
}
