import {calculateEstimates,type EstimateInput} from "./estimates";
import {readFreezeHistory,type FreezeRecord} from "./offer-package-freeze";
import {validPurchaseDate} from "./material-purchase-basis";

export const ACTUAL_LIMIT=300;
export const ACTUAL_CATEGORIES=["material","labor","equipment","transport","disposal","other"] as const;
export type ActualCategory=(typeof ACTUAL_CATEGORIES)[number];
export type ActualCosts=Record<ActualCategory,number>;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const txt=(v:unknown,n:number,min=1):v is string=>typeof v==="string"&&v.trim().length>=min&&v.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v);
const date=(v:unknown):v is string=>typeof v==="string"&&validPurchaseDate(v)&&v>="2000-01-01"&&v<="2199-12-31";
const integer=(n:unknown,min=0,max=1e12):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=min&&n<=max;
const empty=():ActualCosts=>({material:0,labor:0,equipment:0,transport:0,disposal:0,other:0});
const sum=(x:ActualCosts)=>Object.values(x).reduce((a,b)=>a+b,0);
const fail=(error:string)=>({ok:false as const,error});
const normalize=(x:string)=>x.normalize("NFKC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
const toCents=(n:number)=>{const a=n*100,f=Math.floor(a);return Number.isFinite(a)&&a>=0&&Number.isSafeInteger(f)?f+(a-f+Math.min(1e-8,Number.EPSILON*Math.max(1,a)*4)>=0.5?1:0):NaN;};
const warsawDate=(value:string|number)=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(value));return ["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value).join("-");};
export const realizationStatus=(s:string)=>s==="submitted"||s==="archived";
export function frozenRealizationRecord(checklist:unknown,revision:unknown,sha:unknown,recordedAt:unknown):FreezeRecord|null{
 if(!integer(revision,1,1e6)||typeof sha!=="string"||!(/^[a-f0-9]{64}$/).test(sha)||!txt(recordedAt,40)||!Number.isFinite(Date.parse(recordedAt)))return null;
 const matches=readFreezeHistory(checklist)?.filter(r=>r.revision===revision&&r.zip.sha256===sha&&r.recordedAt===recordedAt);
 return matches?.length===1?matches[0]:null;
}
export type RealizationRow={id:string;label:string;reference:string;documentRevision:string;unit:string;quantity:number;laborHours:number;costs:ActualCosts;rounding:number;total:number};
export type RealizationBasis={schema:1;revision:number;zipSha:string;recordedAt:string;documentKey:string;offerAnchor:string;laborRate:number;total:number;rows:RealizationRow[];warnings:string[]};
/** Only the exact frozen cost basis is projected. No original invoice or unrelated snapshot fields leave the server. */
export function projectRealizationBasis(input:EstimateInput,freeze:FreezeRecord):RealizationBasis|null{
 if(input.revision!==freeze.revision||!Array.isArray(input.rows)||input.rows.length>750||!Number.isFinite(input.labor_rate)||input.labor_rate<0)return null;
 const full=calculateEstimates(input).variants.full;
 if(full.directCost===null||!full.rows.length)return null;
 const rows:RealizationRow[]=[],ids=new Set<string>();
 for(const x of full.rows){const r=x.row,q=r.quantity;
  if(!txt(r.id,100)||ids.has(r.id)||!txt(r.label,250)||!txt(r.unit,30)||!Number.isFinite(q)||q<0)return null;
  ids.add(r.id);
  const laborHours=r.labor_hours*q,costs:ActualCosts={material:toCents(r.material*q),labor:toCents(laborHours*input.labor_rate),equipment:toCents(r.equipment*q),transport:toCents(r.transport*q),disposal:toCents(r.disposal*q),other:toCents(r.other*q)},total=toCents(x.lineCost);
  if(!Object.values(costs).every(v=>integer(v))||!integer(total)||!Number.isFinite(laborHours)||laborHours<0)return null;
  const rounding=total-sum(costs);if(Math.abs(rounding)>6)return null;
  rows.push({id:r.id,label:r.label,reference:r.reference??"",documentRevision:r.document_revision??"",unit:r.unit,quantity:q,laborHours,costs,rounding,total});
 }
 const total=rows.reduce((s,r)=>s+r.total,0);
 if(!integer(total)||total!==toCents(full.directCost))return null;
 return {schema:1,revision:freeze.revision,zipSha:freeze.zip.sha256,recordedAt:freeze.recordedAt,documentKey:freeze.documentKey,offerAnchor:freeze.offerAnchor,laborRate:input.labor_rate,total,rows,warnings:full.issues.map(i=>i.message)};
}
export type ActualEntry={document:string;line:string;date:string;rowId:string|null;category:ActualCategory;mode:"invoice"|"hours";net:number;hours:number|null;rate:number|null;basis:string;reason:string};
export type CompletedRow={rowId:string;basis:string};
export type ActualDraft={contractDay:string;asOf:string;contractBasis:string;signed:true;entries:ActualEntry[];completed:CompletedRow[];extraReviewed:boolean};
const cat=(v:unknown):v is ActualCategory=>typeof v==="string"&&(ACTUAL_CATEGORIES as readonly string[]).includes(v);
export function actualCents(value:string):number|null{
 const s=value.trim().replace(",",".");if(!/^\d{1,11}(?:\.\d{1,2})?$/.test(s))return null;
 const [a,b=""]=s.split("."),n=Number(a)*100+Number(b.padEnd(2,"0"));return integer(n)?n:null;
}
export function actualHours(value:string):number|null{
 const s=value.trim().replace(",",".");if(!/^\d{1,8}(?:\.\d{1,3})?$/.test(s))return null;const n=Number(s);return Number.isFinite(n)&&n>0&&n<=1e8?n:null;
}
export function actualHoursCost(hours:number,rate:number):number|null{
 if(!Number.isFinite(hours)||hours<=0||hours>1e8||Math.abs(hours*1000-Math.round(hours*1000))>1e-5||!integer(rate,1,1e8))return null;
 const n=Math.round(hours*rate+1e-7);return integer(n,1)?n:null;
}
export function solveRealization(raw:unknown,basis:RealizationBasis,now:number){
 if(!obj(raw)||!exact(raw,["contractDay","asOf","contractBasis","signed","entries","completed","extraReviewed"])||raw.signed!==true||!txt(raw.contractBasis,300)||!date(raw.contractDay)||!date(raw.asOf)||!Number.isFinite(now)||!Number.isFinite(Date.parse(basis.recordedAt))||raw.contractDay<warsawDate(basis.recordedAt)||raw.asOf<raw.contractDay||raw.asOf>warsawDate(now)||!Array.isArray(raw.entries)||raw.entries.length>ACTUAL_LIMIT||!Array.isArray(raw.completed)||raw.completed.length>basis.rows.length||typeof raw.extraReviewed!=="boolean")return fail("Potwierdź zawartą umowę, datę po zamrożeniu oraz dzień rozliczenia nie późniejszy niż dziś.");
 const rows=new Map(basis.rows.map(r=>[r.id,r])),entries:ActualEntry[]=[],seen=new Set<string>(),laborModes=new Map<string|null,ActualEntry["mode"]>(),byRow=new Map<string|null,{costs:ActualCosts;hours:number;entries:ActualEntry[]}>(),closed=new Map<string,string>();
 for(const x of raw.completed){if(!obj(x)||!exact(x,["rowId","basis"])||typeof x.rowId!=="string"||!rows.has(x.rowId)||closed.has(x.rowId)||!txt(x.basis,300))return fail("Nieaktualne lub powtórzone potwierdzenie zakończenia pozycji.");closed.set(x.rowId,x.basis);}
 for(const x of raw.entries){
  if(!obj(x)||!exact(x,["document","line","date","rowId","category","mode","net","hours","rate","basis","reason"])||!txt(x.document,120)||!txt(x.line,80)||!date(x.date)||x.date<raw.contractDay||x.date>raw.asOf||!(x.rowId===null||typeof x.rowId==="string"&&rows.has(x.rowId))||!cat(x.category)||!integer(x.net,1)||!txt(x.basis,300)||!txt(x.reason,300))return fail("Nieprawidłowe zdarzenie: dokument, pozycja, data, koszt netto, przypisanie lub powód.");
  const k=JSON.stringify([normalize(x.document),normalize(x.line)]);
  if(seen.has(k))return fail("Powtórzony dokument i numer pozycji. Nie licz faktury lub ewidencji dwukrotnie.");seen.add(k);
  if(x.mode==="hours"){
   if(x.category!=="labor"||typeof x.hours!=="number"||typeof x.rate!=="number"||actualHoursCost(x.hours,x.rate)!==x.net)return fail("Roboczogodziny i stawka muszą odpowiadać rzeczywistemu kosztowi netto.");
  }else if(x.mode!=="invoice"||x.hours!==null||x.rate!==null)return fail("Kwota z dokumentu nie może jednocześnie zawierać rozliczenia godzin.");
  if(x.category==="labor"){
   const prior=laborModes.get(x.rowId);if(prior&&prior!==x.mode)return fail("Nie łącz faktury robocizny z godzinami dla tej samej pozycji. Rozlicz tylko jedną podstawę, aby uniknąć dublowania.");laborModes.set(x.rowId,x.mode);
  }
  const e=x as ActualEntry,group=byRow.get(e.rowId)??{costs:empty(),hours:0,entries:[]};group.costs[e.category]+=e.net;group.hours+=e.hours??0;group.entries.push(e);byRow.set(e.rowId,group);entries.push(e);
 }
 const planned=empty(),actual=empty();let totalActual=0,rounded=0,completedPlan=0,completedActual=0;
 const comparisons=basis.rows.map(r=>{
  const g=byRow.get(r.id),done=closed.has(r.id);const costs=g?.costs??empty(),v=sum(costs);
  for(const k of ACTUAL_CATEGORIES){planned[k]+=r.costs[k];actual[k]+=costs[k];}
  totalActual+=v;rounded+=r.rounding;if(done){completedPlan+=r.total;completedActual+=v;}
  const components=ACTUAL_CATEGORIES.map(k=>({category:k,planned:r.costs[k],actual:done||g?.entries.some(e=>e.category===k)?costs[k]:null,delta:done?costs[k]-r.costs[k]:null}));
  return {row:r,completed:done,completionBasis:closed.get(r.id)??null,actual:done||g?v:null,delta:done?v-r.total:null,hours:g?.entries.some(e=>e.mode==="hours")?g.hours:null,laborHoursDelta:done&&g?.entries.some(e=>e.mode==="hours")?g.hours-r.laborHours:null,components,entries:g?.entries??[]};
 });
 const extra=byRow.get(null),extraTotal=extra?sum(extra.costs):0;
 for(const k of ACTUAL_CATEGORIES)actual[k]+=extra?.costs[k]??0;
 totalActual+=extraTotal;
 if(![...Object.values(planned),...Object.values(actual),totalActual,completedPlan,completedActual,extraTotal].every(n=>integer(n)))return fail("Suma kosztów przekracza zakres kalkulatora.");
 const final=closed.size===basis.rows.length&&raw.extraReviewed&&basis.warnings.length===0;
 return {ok:true as const,comparisons,planned,actual,rounding:rounded,plannedTotal:basis.total,actualTotal:totalActual,finalDelta:final?totalActual-basis.total:null,completedPlan,completedActual,completedDelta:completedActual-completedPlan,completedCount:closed.size,extraTotal,extraEntries:extra?.entries??[],final,entryCount:entries.length};
}

export const ACTUAL_TSV_HEADER="dokument\tpozycja\tdata\tid_full\tkategoria\ttryb\tnetto_pln\trg\tstawka_pln\tzrodlo\tpowod";
/** Local paste of explicit metadata, not OCR, not reading an external invoice. */
export function parseActualTsv(text:string){
 if(text.length>200000)return fail("Wklej maksymalnie 200 kB danych.");
 const rows=text.replace(/^\uFEFF/,"").replace(/\r\n/g,"\n").trimEnd().split("\n");
 if(rows[0]!==ACTUAL_TSV_HEADER||rows.length<2||rows.length>ACTUAL_LIMIT+1)return fail("Wymagany dokładny nagłówek TSV i do 300 wierszy.");
 const entries:ActualEntry[]=[];
 for(let i=1;i<rows.length;i++){
  const p=rows[i].split("\t");if(p.length!==11)return fail("Wiersz "+(i+1)+": wymagane 11 kolumn.");
  const [document,line,day,rowId,category,mode,netRaw,hoursRaw,rateRaw,basis,reason]=p;
  if(!cat(category)||(mode!=="invoice"&&mode!=="hours")||!rowId)return fail("Wiersz "+(i+1)+": nieprawidłowa kategoria, tryb lub ID FULL.");
  const hours=mode==="hours"?actualHours(hoursRaw):null,rate=mode==="hours"?actualCents(rateRaw):null;
  if(mode==="hours"&&(hours===null||rate===null||category!=="labor"||netRaw.trim()!=="")||mode==="invoice"&&(hoursRaw.trim()!==""||rateRaw.trim()!==""))return fail("Wiersz "+(i+1)+": oddziel kwotę dokumentu od godzin i stawki.");
  const net=mode==="hours"?actualHoursCost(hours!,rate!):actualCents(netRaw);
  if(net===null||net<=0)return fail("Wiersz "+(i+1)+": nieprawidłowa kwota.");
  entries.push({document,line,date:day,rowId:rowId==="__EXTRA__"?null:rowId,category,mode,net,hours,rate,basis,reason});
 }
 return {ok:true as const,entries};
}
