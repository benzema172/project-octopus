import {deductionMatchesRow} from "./historical-deduction";
import {calculateEstimates,type EstimateInput,type EstimateSource} from './estimates';
import type {LocalDocumentPassage} from './local-document-semantic';
import {scopeDocumentRole} from './scope-agent';
import {validDrawingOcrProvenance,type OcrRotation} from './drawing-ocr-layout';
import type {PdfGeometry} from './pdf-page-compare';

export type DrawingOcrProvenance={engine:"tesseract.js-7.0.0";line:number;confidence:number;rotation:OcrRotation};
export type DrawingLabel={text:string;start:number;end:number;x:number;y:number;w:number;h:number;ocr?:DrawingOcrProvenance};
export type DrawingLabels={status:'ready'|'partial'|'empty'|'unavailable';labels:DrawingLabel[]};
const invalidLabels:DrawingLabels={status:'unavailable',labels:[]};
export function validateDrawingLabels(raw:unknown,g:PdfGeometry):DrawingLabels{
 if(!raw||typeof raw!=='object')return invalidLabels;
 const a=raw as DrawingLabels;
 if(!['ready','partial','empty','unavailable'].includes(a.status)||!Array.isArray(a.labels)||a.labels.length>600)return invalidLabels;
 if((a.status==='empty'||a.status==='unavailable')&&a.labels.length)return invalidLabels;
 if(a.status==='ready'&&!a.labels.length)return invalidLabels;
 let prior=-1;
 for(const l of a.labels){
  if(!l||typeof l.text!=='string'||l.text.length<2||l.text.length>200||!/[^\s]/.test(l.text)||
   !Number.isInteger(l.start)||!Number.isInteger(l.end)||l.start<0||l.start<prior||l.end<=l.start||l.end>12000||l.ocr!==undefined&&(!validDrawingOcrProvenance(l.ocr)||l.end-l.start!==l.text.length)||
   ![l.x,l.y,l.w,l.h].every(Number.isFinite)||l.x<0||l.y<0||l.w<=0||l.h<=0||l.x+l.w>g.width||l.y+l.h>g.height)return invalidLabels;
  prior=l.end;
 }
 return a;
}
const fold=(v:string)=>v.normalize('NFKD').replace(/\p{M}/gu,'').replace(/ł/gi,'l').toLowerCase();
const tokens=(v:string):string[]=>fold(v).match(/[a-z]+\d*|\d+(?:[.,]\d+)?/g)??[];
const norm=(v:string)=>tokens(v).join(' ');
const unit=(v:string)=>fold(v).trim().replace(/\s/g,'').replace(/\.$/,'').replace(/^m\^?2$/,'m2').replace(/^m\^?3$/,'m3').replace(/^mb$/,'m').replace(/^sztuk[ai]?$/,'szt');
const words=(v:string)=>new Set(tokens(v).filter(t=>t.length>=4&&!/^\d/.test(t)));
const has=(t:Set<string>,p:RegExp)=>[...t].some(w=>p.test(w));
type Family='tile'|'panel'|'paving'|'vinyl'|'pipe'|'valve'|'pump'|'paint'|'insulation';
function semantics(v:string){
 const t=words(v),f=new Set<Family>();
 if((has(t,/^(plytk|gres|terrakot|terakot|glazur)/)||has(t,/^ceramiczn/)&&has(t,/^posadz|^podlog|^scian|^scien/))&&!has(t,/^elektronicz|^drukowan|^rur|^przewod/))f.add('tile');
 if(has(t,/^panel/)&&!has(t,/^rozdzielnic|^elektrycz|^fotowolta|^sterownicz|^akustycz/))f.add('panel');
 if(has(t,/^kostk/)&&has(t,/^bruk|^nawierzchni/)||has(t,/^nawierzchni/)&&has(t,/^prefabryk/)&&has(t,/^beton|^grafitow/))f.add('paving');
 if(has(t,/^winyl|^wykladzin|^linoleum/))f.add('vinyl');
 if(has(t,/^rur|^przewod/))f.add('pipe');
 if(has(t,/^zawor|^zasuw|^armatur/))f.add('valve');
 if(has(t,/^pomp/))f.add('pump');
 if(has(t,/^malow|^farb/))f.add('paint');
 if(has(t,/^izolac|^ociepl/))f.add('insulation');
 const zones=new Set<string>();
 if(has(t,/^posadz|^podlog/))zones.add('floor');
 if(has(t,/^scian|^scien/))zones.add('wall');
 if(has(t,/^sufit|^strop/))zones.add('ceiling');
 if(has(t,/^nawierzchni|^chodnik|^jezdni|^plac/))zones.add('outside');
 const destructive=/\b(?:rozbiork\w*|demontaz\w*|skuci\w*|usuni[eę]ci\w*|skuw\w*)\b/.test(fold(v));
 // Only explicitly written technical dimensions/classes; row or room numbers are not specifications.
 const specs=[...fold(v).matchAll(/\b(?:dn|pn|sdr)\s*\d+(?:[.,]\d+)?\b|\b\d+(?:[.,]\d+)?\s*(?:mm|cm|kw|v|bar)\b/g)].map(x=>x[0].replace(/\s/g,'').replace(',','.')).sort();
 const symbol=fold(v).match(/^\s*([a-z]{1,3}[-.]?\d{1,4}[a-z]?)\s*$/)?.[1];
 return {t,f,zones,destructive,specs,symbol};
}
export type DrawingCostRow={id:string;label:string;reference:string|null;documentRevision:string|null;unit:string;quantity:number;origin:EstimateSource;variants:string[];unitCost:number|null;lineCost:number|null};
export type DrawingEstimateIndex={revision:number;rows:DrawingCostRow[];valid:boolean};
export function drawingEstimateIndex(input:EstimateInput):DrawingEstimateIndex{
 if(!input||!Array.isArray(input.rows)||input.rows.length>750||!Number.isInteger(input.revision)||input.revision!<0)return {revision:0,rows:[],valid:false};
 const revision=input.revision!;
 if(!revision&&input.rows.length)return {revision,rows:[],valid:false};
 const ids=new Set<string>();
 for(const r of input.rows){
  if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||typeof r.label!=='string'||!r.label.trim()||r.label.length>250||
   typeof r.unit!=='string'||!r.unit.trim()||r.unit.length>24||typeof r.quantity!=='number'||!Number.isFinite(r.quantity)||(r.quantity<0&&!deductionMatchesRow(r.historical_deduction,r as unknown as Record<string,unknown>))||
   !['boq','design','added'].includes(r.source)||!Array.isArray(r.applies_to))return {revision,rows:[],valid:false};
  ids.add(r.id);
 }
 try{
  const result=calculateEstimates(input);
  if(result.issues.some(i=>i.severity==="error"&&i.path.includes("historical_deduction")))return {revision,rows:[],valid:false};
  const priced=new Map<string,{unitCost:number;lineCost:number}>();
  for(const v of Object.values(result.variants))for(const l of v.rows)if(l.row.pricing_state==='confirmed')priced.set(l.row.id,{unitCost:l.unitCost,lineCost:l.lineCost});
  return {revision,valid:true,rows:input.rows.filter(r=>!r.historical_deduction).map(r=>({id:r.id,label:r.label,reference:r.reference??null,documentRevision:r.document_revision??null,unit:r.unit,quantity:r.quantity,origin:r.source,variants:r.applies_to.filter(v=>['boq','design','full'].includes(v)),
   unitCost:priced.get(r.id)?.unitCost??null,lineCost:priced.get(r.id)?.lineCost??null}))};
 }catch{return {revision,rows:[],valid:false};}
}
export type DrawingMatch={row:DrawingCostRow;kind:'exact_text'|'material_context'|'material_uncertain'|'symbol_reference'|'related_layer'|'user_reviewed';why:string};
const rank={user_reviewed:-1,exact_text:0,material_context:1,symbol_reference:2,material_uncertain:3,related_layer:4};
type IndexedRow={row:DrawingCostRow;s:ReturnType<typeof semantics>;normalized:string};
function prepare(rows:DrawingCostRow[]):IndexedRow[]{return rows.map(row=>({row,s:semantics(row.label),normalized:norm(row.label)}));}
function matches(label:string,rows:IndexedRow[],measureUnit?:string):DrawingMatch[]{
 const q=semantics(label),normalized=norm(label);if(!normalized||normalized.length<2)return [];
 const found:DrawingMatch[]=[];
 for(const {row,s,normalized:rnorm} of rows){
  if(measureUnit&&unit(measureUnit)!==unit(row.unit))continue;
  if(q.destructive!==s.destructive)continue;
  const shared=[...q.f].filter(x=>s.f.has(x)),zones=[...q.zones].filter(x=>s.zones.has(x));
  if(q.zones.size&&s.zones.size&&zones.length===0)continue;
  // Same explicit parameter type with different values is a conflict; absent specifications are unresolved.
  if(q.specs.length&&s.specs.length&&q.specs.join('|')!==s.specs.join('|'))continue;
  const incompleteSpecs=q.specs.join('|')!==s.specs.join('|');
  let kind:DrawingMatch['kind']|null=null,why='';
  if(normalized===rnorm&&normalized.length>=4){kind='exact_text';why='Zgodny tekst oznaczenia i opis pozycji; zakres wymaga sprawdzenia.';}
  else if(q.symbol&&row.reference&&fold(row.reference).split(/[^a-z0-9.-]+/u).includes(q.symbol)){kind='symbol_reference';why='Oznaczenie występuje w odwołaniu pozycji; sprawdź legendę.';}
  else if(shared.length&&q.f.size===1&&s.f.size===1){
   if(q.zones.size===1&&s.zones.size===1&&zones.length===1&&!incompleteSpecs){kind='material_context';why='Wspólny rodzaj materiału i kontekst robót; sprawdź zakres i parametry.';}
   else{kind='material_uncertain';why=incompleteSpecs?'Wspólny materiał, ale niepełne parametry.':'Wspólny materiał, niejednoznaczne miejsce lub zastosowanie.';}
  }else if(q.f.size===1&&q.zones.size===1&&zones.length===1&&s.zones.size===1&&!s.f.size&&has(s.t,/^podklad|^gruntow|^klej|^wylewk|^przygotowani|^wyrownani|^jastrych/)){
   kind='related_layer';why='Możliwa powiązana warstwa tego samego rodzaju powierzchni, nie dowód włączenia.';
  }
  if(kind)found.push({row,kind,why});
 }
 return found.sort((a,b)=>rank[a.kind]-rank[b.kind]||a.row.label.localeCompare(b.row.label,'pl')||a.row.id.localeCompare(b.row.id)).slice(0,12);
}
export function buildDrawingMatcher(index:DrawingEstimateIndex){
 const rows=prepare(index.valid?index.rows:[]);
 return (label:string,measureUnit?:string)=>matches(label,rows,measureUnit);
}
export function canCompareQuantity(row:DrawingCostRow,measurementUnit:string,value:number,wholeScope:boolean){
 return wholeScope&&unit(measurementUnit)===unit(row.unit)&&Number.isFinite(value)&&value>=0&&Number.isFinite(row.quantity)&&row.quantity>=0;
}

export type DrawingPageEvidence={documentKey:string;revision:number;sha256:string;name:string;page:number;total:number;geometry:PdfGeometry;blob:Blob;labels:{label:DrawingLabel;matches:DrawingMatch[]}[]};
export const DRAWING_SESSION_PAGES=8;
export function upsertDrawingEvidence(previous:DrawingPageEvidence[],page:DrawingPageEvidence):DrawingPageEvidence[]{
 return [...previous.filter(p=>p.documentKey===page.documentKey&&p.revision===page.revision&&(p.sha256!==page.sha256||p.page!==page.page)),page].slice(-DRAWING_SESSION_PAGES);
}
export function reverseDrawingEvidence(pages:DrawingPageEvidence[],row:DrawingCostRow,revision:number,documentKey:string){
 return pages.filter(p=>p.revision===revision&&p.documentKey===documentKey).flatMap(page=>page.labels.flatMap(entry=>{
  const match=entry.matches.find(m=>m.row.id===row.id&&m.row.label===row.label&&m.row.unit===row.unit&&m.row.quantity===row.quantity&&m.row.reference===row.reference);
  return match?[{page,label:entry.label,match}]:[];
 })).slice(0,12);
}
export function findProjectPassages(row:DrawingCostRow,passages:readonly LocalDocumentPassage[]){
 const q=semantics(row.label),r=norm(row.label),found:{passage:LocalDocumentPassage;why:string;rank:number}[]=[];
 for(const p of passages.slice(0,1200)){
  const s=semantics(p.quote),text=norm(p.quote);
  if(!text||s.destructive!==q.destructive)continue;
  if(q.zones.size&&s.zones.size&&![...q.zones].some(z=>s.zones.has(z)))continue;
  if(q.specs.length&&s.specs.length&&q.specs.join('|')!==s.specs.join('|'))continue;
  if(r.length>=8&&(' '+text+' ').includes(' '+r+' ')){found.push({passage:p,rank:0,why:'Opis pozycji występuje w cytacie.'});continue;}
  if(q.f.size===1&&s.f.size===1&&[...q.f].some(f=>s.f.has(f))){
   const consistent=q.zones.size===1&&s.zones.size===1&&[...q.zones].some(z=>s.zones.has(z))&&q.specs.join('|')===s.specs.join('|');
   found.push({passage:p,rank:consistent?1:2,why:consistent?'Wspólny materiał i kontekst; zweryfikuj zakres.':'Wspólny materiał, niepełny kontekst lub parametry.'});
  }
 }
 return found.sort((a,b)=>a.rank-b.rank||Number(a.passage.id)-Number(b.passage.id)).slice(0,8);
}

/** AI retrieval candidates only, never evidence of a match. Exclude explicit
 * contradictions before either model receives text. Scope is bounded and source
 * roles are title-based; unknown or mixed attributes are not proof. */
export const PROJECT_AI_PASSAGE_LIMIT=100;
export function guardedProjectAiPassages(row:DrawingCostRow,passages:readonly LocalDocumentPassage[]){
 const eligible:{passage:LocalDocumentPassage;overlap:number}[]=[];
 const q=semantics(row.label),qUnit=unit(row.unit);let checked=0,excluded=0;
 const seen=new Set<string>();
 const boilerplate=/^(?:robot\w*|wykon\w*|montaz\w*|dostaw\w*|material\w*|pozyc\w*|zakres\w*|ilosc\w*|zgodn\w*|wymian\w*|regulac\w*|wraz|nalezy|projekt\w*|prace|koszt\w*|przedmiar\w*|budow\w*)$/;
 if(row.quantity<0||!row.label.trim()||!qUnit)return {passages:[] as LocalDocumentPassage[],checked,excluded,eligible:0,partial:false};
 for(const p of passages.slice(0,1200)){
  checked++;const role=scopeDocumentRole(p.title),s=semantics(p.quote),n=fold(p.quote);
  const units=new Set([...n.matchAll(/\b\d+(?:[,.]\d+)?\s*(m\^?[23]|mb|m|szt(?:uk[ai]?)?|kpl)\b/gu)].map(m=>unit(m[1])));
  // Ranking cannot supply missing positive scope evidence. Known material/element
  // families require a shared family; for unclassified rows require a specific
  // shared term, not generic construction verbs.
  const sharedFamily=[...q.f].some(f=>s.f.has(f));
  const sharedSpecific=[...q.t].some(t=>!boilerplate.test(t)&&s.t.has(t));
  const positive=q.f.size>0?sharedFamily:sharedSpecific;
  const key=p.documentId+"\0"+p.version+"\0"+p.offset+"\0"+p.quote;
  if(!positive||!["design","specification","opz","clarification"].includes(role)||p.version===null||p.quote.trim().length<5||p.quote.includes("?")||
   /\b(?:poza zakresem|nie (?:nalezy|obejmuje|wykonac|przewiduje|wymaga|dopuszcza)|bez (?:wykonan\w*|montaz\w*|dostaw\w*|ukladan\w*|robot\w*))\b/u.test(n)||
   q.destructive!==s.destructive||(q.zones.size&&s.zones.size&&![...q.zones].some(z=>s.zones.has(z)))||
   (q.specs.length&&s.specs.length&&q.specs.join('|')!==s.specs.join('|'))||
   (units.size>0&&(!units.has(qUnit)||units.size>1))||seen.has(key)){excluded++;continue;}
  seen.add(key);const overlap=[...q.t].filter(t=>s.t.has(t)).length+4*[...q.f].filter(f=>s.f.has(f)).length+2*[...q.zones].filter(z=>s.zones.has(z)).length;
  eligible.push({passage:p,overlap});
 }
 eligible.sort((a,b)=>b.overlap-a.overlap||Number(a.passage.id)-Number(b.passage.id));
 return {passages:eligible.slice(0,PROJECT_AI_PASSAGE_LIMIT).map(x=>x.passage),checked,excluded,eligible:eligible.length,partial:eligible.length>PROJECT_AI_PASSAGE_LIMIT||passages.length>1200};
}
