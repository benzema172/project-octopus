import type { EstimateRow } from "./estimates";

export type ImpactCandidate={id:string;label:string;reference:string;variants:string[];kind:"position"|"ambiguous_position"|"phrase";evidence:string;review?:CorrectionReview};
const normalize=(value:string)=>value.normalize("NFKC").toLocaleLowerCase("pl").replace(/[\p{P}\p{S}]+/gu," ").replace(/\s+/gu," ").trim();
const positionPattern=/(?:^|[^\p{L}\p{N}])(?:poz\.?|pozycj(?:a|e|ę|i|ach))\s*(?:nr\.?\s*)?(\d{1,5}(?:[.-]\d{1,5}){0,3})(?!\d|[.-]\d)/giu;
function positions(value:string){return [...new Set([...value.matchAll(positionPattern)].map(m=>m[1]))];}
function safe(s:unknown,max:number){return typeof s==="string"?s.trim().slice(0,max):"";}
type CorrectionReview={kind:"quantity"|"already"|"check";source:string;current?:number;proposed?:number;unit?:string;note:string};
type AnswerCheck={label:string;quote:string};
const answerMarker=/(?:^|\n)\s*ODPOWIED[ŹZ](?:\s+NA\s+PYTANIE)?(?:\s+NR)?\s*\d*\s*[:.]?\s*/giu;
const questionMarker=/(?:^|\n)\s*PYTANIE(?:\s+NR)?\s*\d+\s*[:.]?/giu;
const unitPattern="m[²³23]|mb|m|kpl\\.?|szt\\.?|t|kg";
const numberPattern="(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3}){1,2}|\\d{1,7})(?:[,.]\\d{1,4})?";
const unitKey=(s:string)=>s.toLowerCase().replace(/\./g,"").replace("²","2").replace("³","3").replace(/^mb$/,"m");
const num=(s:string)=>Number(s.replace(/\s/g,"").replace(",","."));
const diameter=(s:string)=>[...new Set([...s.matchAll(/(?:DN\s*|[Øø⌀]\s*)(\d{2,4})(?!\d)/giu)].map(m=>Number(m[1])))];
const isDrain=(s:string)=>/kanalizacj|kanał/iu.test(s)&&!/wodociąg/iu.test(s);
function answerParts(text:string){
 const markers=[...text.matchAll(answerMarker)];
 // Never regard the bidder's question as an unconditional answer.
 if(!markers.length)return [{context:text,answer:[...text.matchAll(questionMarker)].length?"":text}];
 return markers.map((m,i)=>{
   const start=m.index!+m[0].length,end=markers[i+1]?.index??text.length;
   const before=text.slice(0,m.index),questions=[...before.matchAll(questionMarker)];
   const q=questions.at(-1),qStart=q?.index??(i?markers[i-1].index!+markers[i-1][0].length:0);
   const answer=text.slice(start,end).split(questionMarker)[0].trim();
   return {context:text.slice(qStart,m.index)+ "\n"+answer,answer};
 }).filter(p=>p.answer);
}
function rowPositions(row:EstimateRow){
 const note=safe(row.note,4000);
 // Imported historical rows retain the explicit PR anchor in their notes.
 // Other free-text note numbers are not a position reference.
 const anchors=[...note.matchAll(/(?:^|[|;])\s*PR\s+(?:sanitarn\w*|drogow\w*|elektryczn\w*|budowlan\w*|konstrukcyjn\w*)\s+poz\.\s*\d+(?:[.-]\d+)*/giu)].map(m=>m[0]);
 return [...new Set([...positions(safe(row.reference,500)),...anchors.flatMap(positions)])];
}
function branch(text:string){
 const found=[[/sanitarn/iu,"sanitary"],[/drogow/iu,"road"],[/elektryczn/iu,"electric"],[/konstrukcyjn/iu,"structural"],[/budowlan/iu,"building"]] as const;
 const matches=found.filter(([pattern])=>pattern.test(text)).map(([,value])=>value);
 return matches.length===1?matches[0]:null;
}
function exactLabel(row:EstimateRow,context:string){
 const label=normalize(safe(row.label,250)),terms=label.split(" ");
 return terms.length>=3&&terms.filter(v=>v.length>=4&&/\p{L}/u.test(v)).length>=2&&label.length>=18&&(" "+normalize(context)+" ").includes(" "+label+" ");
}
function correction(row:EstimateRow,context:string,answer:string,unique:boolean):CorrectionReview|undefined{
 if(!unique||!Number.isFinite(row.quantity)||row.quantity<0||!row.unit)return undefined;
 const unit=unitKey(row.unit);
 const uncertain=/\b(?:nie|ewentualn\w*|około|szacunkow\w*|alternatyw\w*|lub|minimum|maksimum)\b/iu;
 // Specific diameter and same kind of pipe allow comparison with an explicit
 // authoritative answer, but never infer a quantity from a different branch.
 const diam=diameter(row.label);
 const lines=answer.split(/[\n;]+/).map(x=>x.trim()).filter(Boolean);
 const matches=lines.flatMap(line=>{
   if(uncertain.test(line)||line.length>350)return [];
   const explicit=new RegExp("(?<![\\p{L}\\d.,+−-])("+numberPattern+")\\s*("+unitPattern+")(?![\\p{L}\\d])","giu");
   const facts=[...line.matchAll(explicit)].filter(m=>unitKey(m[2])===unit);
   if(facts.length!==1)return [];
   const samePipe=diam.length===1&&diameter(line).length===1&&diameter(line)[0]===diam[0]&&isDrain(row.label)&&isDrain(line);
   const sameLabel=exactLabel(row,line);
   if(!samePipe&&!sameLabel)return [];
   // A quantity comparison is only a review suggestion, not a row rewrite.
   const proposed=num(facts[0][1]); if(!Number.isFinite(proposed)||proposed<0)return [];
   return [{source:line,current:row.quantity,proposed,unit,note:"Porównanie ilości; sprawdź zakres, jednostkę, ceny i powiązane roboty przed zmianą."}];
 });
 if(matches.length===1)return {...matches[0],kind:matches[0].current===matches[0].proposed?"already":"quantity"};
 if(matches.length>1)return {kind:"check",source:matches.map(m=>m.source).join(" | ").slice(0,500),note:"Więcej niż jedna ilość. Wyjaśnij zakres przed korektą."};
 // Recognize an explicit before/after pair only in the same position clause.
 if(positions(context).length===1){
  const pair=new RegExp("\\bz\\s+("+numberPattern+")\\s*("+unitPattern+")\\s+na\\s+("+numberPattern+")\\s*("+unitPattern+")(?![\\p{L}\\d])","giu");
  const hits=[...answer.matchAll(pair)];
  if(hits.length===1&&!uncertain.test(answer)&&unitKey(hits[0][2])===unit&&unitKey(hits[0][4])===unit){
   const old=num(hits[0][1]),proposed=num(hits[0][3]);
   if(row.quantity===old||row.quantity===proposed)return {kind:row.quantity===proposed?"already":"quantity",source:hits[0][0],current:row.quantity,proposed,unit,note:"Jawna korekta z odpowiedzi; sprawdź wpływ na pozostałe roboty i koszt."};
   return {kind:"check",source:hits[0][0],note:"Zapisana ilość nie odpowiada ani poprzedniej, ani nowej wartości. Sprawdź rewizję."};
  }
 }
 return undefined;
}
function checksFor(answer:string):AnswerCheck[]{
 const rules=[[/odwodnieni|pomp\w*|igłofiltr/iu,"Odwodnienie i sprzęt"],[/obudow\w*\s+systemow|wąskoprzestrzen|szalunk/iu,"Technologia i zabezpieczenie wykopu"],[/gruntem[^.!?]{0,80}z dowozu|wymian\w*\s+grunt|wywóz|urobek|utylizacj/iu,"Bilans gruntu, transport i zagospodarowanie"],[/\bPN\s*\d+|[Øø⌀]\s*\d+|\bDN\s*\d+|podsypk|podbudow|gruboś|\bgr\./iu,"Parametry, materiały i roboty powiązane"],[/\d+(?:[,.]\d+)?\s*(?:m[²³23]|mb|m|kpl|szt)(?![\p{L}\d])/iu,"Ilości i jednostki"],[/przerw\w*\s+w dostawie|ciągłoś/iu,"Organizacja wykonania i ciągłość usług"]] as const;
 return rules.flatMap(([p,label])=>{const m=p.exec(answer);if(!m)return [];const start=Math.max(0,answer.lastIndexOf("\n",m.index)+1);const next=answer.indexOf("\n",m.index);return [{label,quote:answer.slice(start,next<0?undefined:next).trim().slice(0,350)}];});
}
export function mapClarificationImpact(excerpt:unknown,rows:readonly unknown[]):{candidates:ImpactCandidate[];checks:AnswerCheck[];matchedCount:number;scannedCount:number;truncated:boolean}{
 const text=safe(excerpt,18000),parts=answerParts(text);
 const valid=rows.slice(0,2000).filter((raw):raw is EstimateRow=>!!raw&&typeof raw==="object"&&typeof(raw as EstimateRow).id==="string"&&typeof(raw as EstimateRow).label==="string");
 const refMap=valid.map(row=>({row,ref:rowPositions(row),branch:branch(safe(row.reference,500)+" "+safe(row.note,4000))}));
 const candidates=new Map<string,ImpactCandidate>();
 for(const part of parts){
  const refs=new Set(positions(part.context)),scope=branch(part.context);
  const hits=refMap.flatMap(({row,ref,branch:rowBranch})=>{
   const label=safe(row.label,250),reference=safe(row.reference,300),variants=["boq","design","full"].filter(v=>Array.isArray(row.applies_to)&&row.applies_to.includes(v));
   if(!label||!row.id||!variants.length||scope&&rowBranch&&rowBranch!==scope)return [];
   const exact=ref.filter(p=>refs.has(p)),phrase=exactLabel(row,part.context);
   if(!exact.length&&!phrase)return [];
   return [{row,label,reference,variants,exact,phrase}];
  });
  for(const h of hits){
   const ambiguous=h.exact.some(p=>hits.filter(other=>other.exact.includes(p)).length>1);
   const kind=h.exact.length?(ambiguous?"ambiguous_position":"position"):"phrase";
   const evidence=h.exact.length?h.exact.map(p=>"poz. "+p).join(", "):h.label;
   // A diameter/label match can disambiguate a single clause, but an
   // ambiguous numbered correspondence must never propose a numeric change.
   const review=correction(h.row,part.context,part.answer,!ambiguous&&rows.length<=2000&&(!h.phrase||hits.filter(other=>normalize(other.label)===normalize(h.label)).length===1));
   const old=candidates.get(h.row.id);
   if(old){if(old.review||review)old.review={kind:"check",source:[old.review?.source,review?.source].filter(Boolean).join(" | ").slice(0,500),note:"Pozycja występuje w kilku odpowiedziach. Sprawdź wszystkie przed korektą."};continue;}
   candidates.set(h.row.id,{id:h.row.id,label:h.label,reference:h.reference,variants:h.variants,kind,evidence,...(review?{review}:{})});
  }
 }
 const priority={position:0,ambiguous_position:1,phrase:2};
 const all=[...candidates.values()].sort((a,b)=>Number(!a.review)-Number(!b.review)||priority[a.kind]-priority[b.kind]);
 const checks=parts.flatMap(p=>checksFor(p.answer)),uniqueChecks=[...new Map(checks.map(c=>[c.label+"|"+c.quote,c])).values()];
 return {candidates:all.slice(0,30),checks:uniqueChecks.slice(0,30),matchedCount:all.length,scannedCount:valid.length,truncated:rows.length>2000||all.length>30||uniqueChecks.length>30||typeof excerpt==="string"&&excerpt.length>18000};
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
