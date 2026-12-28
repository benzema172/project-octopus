import type {EstimateInput,EstimateRow} from "./estimates";
import {quantityUnit} from "./quantity-agent";

const normalized=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase("pl-PL").replace(/\s+/gu," ");
const fold=(s:string)=>normalized(s).normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const stop=new Set(["oraz","przy","istniejacy","wykonanie","wykonania","roboty","material","materialy","wraz","tylko","wedlug","poz","prace","wlasne","trasy","glowna","glownej","gruntu","gruntem","piasku","piaskowej","grubosci","regulacja","regulacji","regulowanie","pionowa","pionowej"]);
// Small intentional vocabulary for inflected construction nouns. These are retrieval hints,
// NOT equivalent specifications. Numeric values, material names and action words stay visible.
const concepts:[RegExp,string][]=[
 [/^hydrant/,"hydrant"],[/^kanaliz|^kanalow|^kanal$/,"kanalizacja"],[/^wodociag/,"wodociag"],[/^przykanalik/,"przykanalik"],
 [/^przylacz/,"przylacze"],[/^studzien/,"studzienka"],[/^studni/,"studnia"],[/^wykop/,"wykop"],[/^zasyp/,"zasypka"],[/^zageszcz/,"zageszczanie"],
 [/^podsyp|^podloz/,"podsypka"],[/^obsyp/,"obsypka"],[/^pomiar/,"pomiary"],[/^rozbior|^rozebr/,"rozbiorka"],[/^nawierzch/,"nawierzchnia"],
 [/^kabl|^kabel/,"kabel"],[/^yaky$/,"yaky"],[/^slu[pb]/,"slup"],[/^beton/,"beton"],[/^zeliw/,"zeliwo"],[/^wymian/,"wymiana"],[/^wloz|^wlaz/,"wlaz"],
 [/^naziem|^nadziem/,"nadziem"],[/^tlucz/,"tluczen"],[/^plyt/,"plyta"],[/^kostk/,"kostka"],[/^rurociag|^rur/,"rura"],
];
function tokens(s:string):Set<string>{
 const words=fold(s).match(/[a-z][a-z0-9]{2,}/g)??[];
 return new Set(words.filter(w=>!stop.has(w)).map(w=>concepts.find(([re])=>re.test(w))?.[1]??w));
}
function quantityComparison(a:EstimateRow,b:EstimateRow){
 const x=quantityUnit(a.unit),y=quantityUnit(b.unit);
 if(!x||!y||!Number.isFinite(a.quantity)||!Number.isFinite(b.quantity)||a.quantity<=0||b.quantity<=0)return {quantityState:"unknown" as const,delta:null,unit:null};
 if(x.dimension!==y.dimension)return {quantityState:"unit" as const,delta:null,unit:null};
 const difference=b.quantity*y.factor-a.quantity*x.factor;
 const delta=Math.abs(difference)<=Math.max(1e-8,Math.abs(a.quantity*x.factor)*1e-9)?0:difference;
 return {quantityState:delta===0?"equal" as const:"different" as const,delta,unit:x.canonical};
}
const specificObjects=new Set(["wodociag","hydrant","studnia","studzienka","przykanalik","yaky"]);
const objects=new Set([...specificObjects,"kanalizacja","przylacze","wykop","zasypka","podsypka","obsypka","nawierzchnia","kabel","slup","wlaz","kostka","rura"]);
function specifications(label:string){
 const t=fold(label);
 return [...new Set((t.match(/\b(?:dn|pn|sn|sdr)\s*\d{1,4}\b|[ø⌀]\s*\d{1,4}\b|\b(?:pe(?:\s*100|\s*80)?|pvc(?:-u)?|zeliw[a-z]*|stalow[a-z]*)\b|\b\d+(?:[,.]\d+)?\s*(?:mm|cm)\b/gu)??[]).map(v=>v.replace(/\s+/gu,"").replace(/^zeliw[a-z]*$/,"żeliwo").replace(/^stalow[a-z]*$/,"stal")))];
}
export type ScopeReplacementHint={row:EstimateRow;reason:"label"|"reference"|"terms"|"object_quantity";matchingTerms:string[];specificationDifference:string|null;quantityState:"unknown"|"unit"|"equal"|"different";delta:number|null;unit:string|null};
export type ScopeReconciliationRow={row:EstimateRow;state:"unresolved"|"noted";hints:ScopeReplacementHint[];hintCount:number};
/** Cross-variant retrieval over already entered rows. No external inference, cost copy,
 * scope acceptance or source amendment. Never treats equal quantities as evidence of identity. */
export function reconcileEstimateVariants(input:EstimateInput){
 const full=input.rows.filter(r=>r.applies_to.includes("full"));
 const baseline=input.rows.filter(r=>r.applies_to.includes("boq")||r.applies_to.includes("design"));
 const labels=new Map<string,number[]>(),refs=new Map<string,number[]>(),terms=new Map<string,number[]>();
 const append=(index:Map<string,number[]>,key:string,i:number)=>{if(!key)return;const found=index.get(key);if(found)found.push(i);else index.set(key,[i]);};
 const fullTokens=full.map((r,i)=>{append(labels,normalized(r.label),i);append(refs,normalized(r.reference??""),i);const ts=tokens(r.label);for(const t of ts)append(terms,t,i);return ts;});
 const result:ScopeReconciliationRow[]=[];
 for(const row of baseline){
  if(row.applies_to.includes("full"))continue;
  if(row.full_scope_note?.trim()){result.push({row,state:"noted",hints:[],hintCount:0});continue;}
  const ts=tokens(row.label),sameLabel=new Set(labels.get(normalized(row.label))??[]),sameReference=new Set(refs.get(normalized(row.reference??""))??[]);
  const possible=new Set([...sameLabel,...sameReference]);const scores=new Map<number,number>();
  for(const t of ts)for(const i of terms.get(t)??[])scores.set(i,(scores.get(i)??0)+1);
  // One common technical word or an equal number is not adequate evidence.
  for(const [i,n] of scores)if(n>=2||[...ts].some(t=>specificObjects.has(t)&&fullTokens[i].has(t)))possible.add(i);
  const hits=[...possible].flatMap(i=>{
   const target=full[i];if(target.id===row.id)return [];
   const q=quantityComparison(row,target),matchingTerms=[...ts].filter(t=>fullTokens[i].has(t));
   const label=sameLabel.has(i),ref=sameReference.has(i);
   const ratio=matchingTerms.length/Math.max(1,Math.min(ts.size,fullTokens[i].size));
   const objectQuantity=q.quantityState==="equal"&&matchingTerms.some(t=>specificObjects.has(t));
   const ownObjects=[...ts].filter(t=>objects.has(t)),otherObjects=[...fullTokens[i]].filter(t=>objects.has(t));
   const differentObjects=ownObjects.length>0&&otherObjects.length>0&&!ownObjects.some(t=>otherObjects.includes(t));
   const words=!differentObjects&&matchingTerms.length>=2&&ratio>=0.5&&q.quantityState!=="unit"&&q.quantityState!=="unknown";
   if(!label&&!ref&&!words&&!objectQuantity)return [];
   const a=specifications(row.label),b=specifications(target.label),specificationDifference=a.length&&b.length&&(a.some(v=>!b.includes(v))||b.some(v=>!a.includes(v)))?a.join(", ")+" ↔ "+b.join(", "):null;
   return [{row:target,reason:label?"label" as const:ref?"reference" as const:words?"terms" as const:"object_quantity" as const,matchingTerms,specificationDifference,...q,score:(label?10000:ref?5000:0)+matchingTerms.length*100+ratio*10+(q.quantityState==="equal"?1:0)}];
  }).sort((a,b)=>b.score-a.score||a.row.id.localeCompare(b.row.id,"pl"));
  result.push({row,state:"unresolved",hints:hits.slice(0,3).map(h=>({row:h.row,reason:h.reason,matchingTerms:h.matchingTerms,specificationDifference:h.specificationDifference,quantityState:h.quantityState,delta:h.delta,unit:h.unit})),hintCount:hits.length});
 }
 const counts=(source:"boq"|"design")=>{
  const rows=baseline.filter(r=>r.applies_to.includes(source)),linked=rows.filter(r=>r.applies_to.includes("full")).length,noted=rows.filter(r=>!r.applies_to.includes("full")&&r.full_scope_note?.trim()).length;
  return {source,rows:rows.length,linked,noted,unresolved:rows.length-linked-noted};
 };
 return {coverage:[counts("boq"),counts("design")],rows:result,fullRows:full.length,additions:full.filter(r=>r.source==="added").length,unresolved:result.filter(r=>r.state==="unresolved").length};
}
