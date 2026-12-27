import {calculateEstimates,type EstimateInput} from "./estimates";
import {projectDocumentKey,type DocVersion} from "./reviewed-project-links";
import {collectLocalDocumentPassages,type LocalDocumentPassage} from "./local-document-semantic";
import {packageType} from "./document-inventory";
import {chatDocumentVersion,type ChatDocument} from "./document-chat";

export const ALTERNATIVE_LIMIT=12;
export const ALTERNATIVE_COSTS=[
 ["material","Materiały (z dostawą tylko jeśli w cenie)"],
 ["rental","Sprzęt, najem, pompy i mobilizacja"],
 ["energy","Paliwo i energia nieuwzględnione w stawkach"],
 ["transport","Transport, kursy i załadunek poza stawkami"],
 ["disposal","Urobek, odbiór i utylizacja"],
 ["service","Usługi, próby, bezpieczeństwo i pozostałe"],
] as const;
export type AlternativeCost=typeof ALTERNATIVE_COSTS[number][0];
export type AltDoc=ChatDocument&DocVersion;
type CostField={amount:string;basis:string};
export type AltOption={name:string;parameters:string;risks:string;approval:"concept"|"reviewed";sourceId:string;sourceLocation:string;approvalNote:string;hours:string;days:string;crew:string;laborBasis:string;costs:Record<AlternativeCost,CostField>;costReviewed:boolean};
export type AltDraft={rowIds:string[];scope:string;scopeReviewed:boolean;options:[AltOption,AltOption]};
const fail=(error:string)=>({ok:false as const,error});
const txt=(x:unknown,min:number,max:number):x is string=>typeof x==="string"&&x.trim().length>=min&&x.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x);
const norm=(s:string)=>s.normalize("NFKC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL");
const dec=(s:unknown,places:number,max:number)=>typeof s==="string"&&new RegExp("^\\d{1,12}(?:[.,]\\d{1,"+places+"})?$").test(s.trim())&&Number(s.replace(",","."))<=max?Number(s.replace(",",".")):null;
const cents=(n:number)=>Math.round((n+Number.EPSILON)*100);
const sourceId=(p:LocalDocumentPassage)=>JSON.stringify([p.documentId,p.version,p.offset,p.quote]);
export type AltSource=LocalDocumentPassage&{key:string};
export function alternativeBasis(input:EstimateInput,key:string|null,revision:number,pending:number,current:boolean,documents:readonly AltDoc[]){
 if(!current||pending!==0||!key||projectDocumentKey(documents)!==key||!Number.isSafeInteger(revision)||revision<1||input.revision!==revision||input.rows.length>750)return fail("Wymagana aktualna zapisana rewizja FULL, jednoznaczne wersje dokumentów i brak niezapisanych zmian lub oczekujących wyjaśnień.");
 const full=calculateEstimates(input).variants.full;
 const ids=new Map<string,number>();for(const row of input.rows)ids.set(row.id,(ids.get(row.id)??0)+1);
 const rows=full.rows.filter(({row:r})=>r.pricing_state==="confirmed"&&r.quantity>0&&ids.get(r.id)===1&&txt(r.reference,1,500)&&txt(r.document_revision,1,500)&&!full.issues.some(i=>i.rowId===r.id||i.relatedRowId===r.id)).map(({row:r,lineCost})=>({id:r.id,label:r.label,reference:r.reference!,documentRevision:r.document_revision!,unit:r.unit,quantity:r.quantity,savedCents:cents(lineCost),hours:r.quantity*r.labor_hours}));
 if(!rows.length)return fail("Nie ma jednoznacznych potwierdzonych pozycji FULL z obmiarem, odwołaniem i rewizją projektu; rozstrzygnij niejasności i zapisz kosztorys.");
 const groups=new Map<string,AltDoc[]>();for(const d of documents){const k=norm(d.title);groups.set(k,[...(groups.get(k)??[]),d]);}
 const selected:AltDoc[]=[];let relevant=0;
 for(const ds of groups.values()){
  if(!ds.some(d=>["project","swz","st","clarifications"].includes(packageType(d.title)??"")))continue;
  relevant++;const vs=ds.map(chatDocumentVersion);if(vs.some(v=>v===null)||new Set(vs).size!==vs.length)continue;
  const max=Math.max(...vs as number[]),d=ds.find(x=>chatDocumentVersion(x)===max)!;
  if(["project","swz","st","clarifications"].includes(packageType(d.title)??""))selected.push(d);
 }
 const extracted=collectLocalDocumentPassages(selected);
 const sources=extracted.passages.filter(p=>p.version!==null).map(p=>({...p,key:sourceId(p)}));
 return {ok:true as const,revision,documentKey:key,rows,sources,laborRate:input.labor_rate,excluded:input.rows.filter(r=>r.applies_to.includes("full")).length-rows.length,reviewIssues:full.issues.map(i=>i.message),sourcePartial:extracted.coverage.truncated>0||extracted.coverage.passageLimitReached||extracted.coverage.readable<selected.length||selected.length!==relevant};
}
export type AltBasis=Extract<ReturnType<typeof alternativeBasis>,{ok:true}>;
export function blankAlternative():AltOption{return {name:"",parameters:"",risks:"",approval:"concept",sourceId:"",sourceLocation:"",approvalNote:"",hours:"",days:"",crew:"",laborBasis:"",costs:Object.fromEntries(ALTERNATIVE_COSTS.map(([k])=>[k,{amount:"",basis:""}])) as AltOption["costs"],costReviewed:false};}

export function compareAlternatives(d:AltDraft,b:AltBasis){
 if(!Array.isArray(d.rowIds)||!d.rowIds.length||d.rowIds.length>ALTERNATIVE_LIMIT||new Set(d.rowIds).size!==d.rowIds.length||!txt(d.scope,8,1200)||d.scopeReviewed!==true)return fail("Wybierz wspólny obmiar (maks. 12 pozycji) oraz potwierdź identyczne granice robót, wymagania i brak dublowania zakresu.");
 const rows=d.rowIds.map(id=>b.rows.find(r=>r.id===id));if(rows.some(r=>!r))return fail("Co najmniej jedna pozycja nie należy już do jednoznacznej aktualnej podstawy.");
 const scopeRows=rows as AltBasis["rows"],primary=scopeRows[0];
 if(!Array.isArray(d.options)||d.options.length!==2||!d.options.every(o=>txt(o.name,2,100))||norm(d.options[0].name)===norm(d.options[1].name))return fail("Podaj dwie różne technologie.");
 const results=[];
 for(const o of d.options){
  if(!txt(o.parameters,5,1200)||!txt(o.risks,5,1200)||!txt(o.laborBasis,5,500)||o.costReviewed!==true)return fail(o.name+": wymagane parametry, ograniczenia i podstawa wydajności oraz potwierdzenie rozłącznych i kompletnych kosztów.");
  const hours=dec(o.hours,3,1e7),days=dec(o.days,3,1500),crew=dec(o.crew,1,1000);
  if(hours===null||days===null||days<=0||crew===null||!Number.isInteger(crew)||hours>crew*days*24+1e-8||(crew===0&&hours!==0))return fail(o.name+": podaj rzeczywiste założenie godzin, dni i całkowitej liczby osób; godziny nie mogą przekroczyć pojemności zespołu.");
  if(crew>0&&hours===0)return fail(o.name+": własna ekipa ma dodatnią liczbę osób, ale brak godzin.");
  let evidence:AltSource|null=null;
  if(o.approval==="reviewed"){
   evidence=b.sources.find(s=>s.key===o.sourceId)??null;
   if(!evidence||(!evidence.pageLabel&&!txt(o.sourceLocation,2,200))||!txt(o.approvalNote,8,500))return fail(o.name+": brak aktualnego dokładnego fragmentu i ręcznego uzasadnienia dopuszczenia (strona lub punkt dokumentu).");
  }else if(o.approval!=="concept")return fail("Nieznany stan dopuszczenia.");
  const parts:{kind:AlternativeCost;amountCents:number;basis:string}[]=[];
  for(const [k] of ALTERNATIVE_COSTS){
   const f=o.costs?.[k],v=dec(f?.amount,2,1e10);
   if(v===null||!txt(f.basis,5,500))return fail(o.name+": każdy składnik wymaga kwoty netto i podstawy, także wyjaśnienia każdego zera.");
   parts.push({kind:k,amountCents:cents(v),basis:f.basis.trim()});
  }
  const laborCents=cents(hours*30),total=parts.reduce((s,p)=>s+p.amountCents,laborCents);
  if(!Number.isSafeInteger(total))return fail("Kwota poza zakresem kalkulatora.");
  results.push({name:o.name.trim(),parameters:o.parameters,risks:o.risks,approval:o.approval,evidence:evidence?{...evidence,location:evidence.pageLabel?"Strona "+evidence.pageLabel:o.sourceLocation,manualReason:o.approvalNote}:null,hours,days,crew,laborBasis:o.laborBasis,laborCents,parts,total,productivity:primary.quantity/days});
 }
 const approved=results.every(r=>r.approval==="reviewed");
 const savedCents=scopeRows.reduce((s,r)=>s+r.savedCents,0),savedHours=scopeRows.reduce((s,r)=>s+r.hours,0);
 if(!Number.isSafeInteger(savedCents))return fail("Zapisana podstawa poza zakresem.");
 return {ok:true as const,revision:b.revision,documentKey:b.documentKey,scope:d.scope,rows:scopeRows,primary:{id:primary.id,unit:primary.unit,quantity:primary.quantity},savedCents,savedLaborRate:b.laborRate,savedHours,results,approved,deltaCents:approved?results[1].total-results[0].total:null,daysDelta:approved?results[1].days-results[0].days:null,scopeOnly:true as const};
}
