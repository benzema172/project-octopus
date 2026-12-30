/** Deterministic hints from a BZP original's numbered public notice fields.
 * Never a current-SWZ verdict, never a case qualification/amount mutation.
 * No contact/payment coordinates, full body, or outside document retrieval. */
export type NoticeFlag="yes"|"no"|"unknown";
export type NoticeExcerpt={field:"5.4"|"5.7"|"5.11"|"6.4.1"|"4.2.2"|"3.6";text:string;fragment:boolean};
export type NoticeFormalEvidence={
  wadium:NoticeFlag;wadiumAmount:number|null;wadiumQuote:NoticeExcerpt|null;
  /** Full, uniquely labelled 6.4 response, not an inference from a null/zero amount. */
  wadiumNoQuote?:string;
  participation:NoticeFlag;security:NoticeFlag;lots:NoticeFlag;
  qualifications:NoticeExcerpt[];visit:NoticeExcerpt|null;
};
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const flag=(v:unknown):NoticeFlag=>v==="yes"||v==="no"?v:"unknown";
// A numbered field must start at its first component: 1.5.3.) is
// the buyer postal-code field, not a second 5.3.) participation field.
const FIELD=/(?<![.\d])\b((?:3|4|5|6|7|8)\.\d{1,2}(?:\.\d{1,2})?)\.?\)\s*/gu;
/** Only numbered fields, not free-text occurrences in another section. */
function blocks(text:string){
 const fields=new Map<string,string[]>(),markers=[...text.matchAll(FIELD)];
 for(let i=0;i<markers.length;i++){
  const m=markers[i],start=m.index!+m[0].length,end=markers[i+1]?.index??text.length;
  const body=text.slice(start,end).split(/\bSEKCJA\s+[IVX]+\b/i)[0].trim();
  // Oversized sections cannot establish completeness or a single amount.
  if(body.length>20000){fields.set(m[1],["", ""]);continue;}
  fields.set(m[1],[...(fields.get(m[1])??[]),body]);
 }
 return fields;
}
function body(fields:Map<string,string[]>,key:string,heading:RegExp):string|null{
 const rows=fields.get(key);
 if(rows?.length!==1)return null;
 const match=heading.exec(rows[0]);return match?rows[0].slice(match[0].length).trim():null;
}
function yesNo(fields:Map<string,string[]>,key:string,heading:RegExp):NoticeFlag{
 const x=body(fields,key,heading);
 // BZP's fixed-choice fields have a literal response. A prefix is not
 // evidence: "Także ...", "Nie ustalono", or "Nie, z wyjątkiem ..."
 // must not determine a whole procedure's qualification or lot scope.
 return /^Tak[.]?$/iu.test(x??"")?"yes":/^Nie[.]?$/iu.test(x??"")?"no":"unknown";
}
const exactNoWadium=/^Zamawiający wymaga (?:wniesienia )?wadium\s*[:.]?\s*Nie[.]?$/iu;
const privateCoordinates=/(?:@|\b(?:telefon|tel(?:\.|\s|:)|e-mail|email|rachun(?:ek|ku|kiem) bankow|numer rachunku|nr rachunku)|\b\d{2}(?:\s?\d{4}){6}\b|\b\d{3}[- ]\d{3}[- ]\d{3}\b)/iu;
const quote=(field:NoticeExcerpt["field"],text:string,keyword:RegExp,max=360,before=65):NoticeExcerpt|null=>{
 const match=keyword.exec(text);if(!match)return null;
 // Keep the entire matched phrase and a bounded surrounding clause. No
 // assertion that an extracted fragment is the full condition.
 let start=Math.max(0,match.index-before),end=Math.min(text.length,match.index+max-before);
 if(start>0){const space=text.indexOf(" ",start);if(space>=0&&space<match.index)start=space+1;}
 if(end<text.length){const space=text.lastIndexOf(" ",end);if(space>match.index+match[0].length)end=space;}
 const excerpt=text.slice(start,end).trim();
 if(!excerpt||excerpt.length>max||privateCoordinates.test(excerpt))return null;
 return {field,text:excerpt,fragment:start>0||end<text.length};
};
const currency=/\b([1-9]\d{0,2}(?:[ .]\d{3}){1,4}|[1-9]\d{0,11}|0)(?:,(\d{2}))?\s*(?:zł(?:otych)?|PLN)(?!\p{L})/giu;
function money(match:RegExpMatchArray){
 const n=Number(match[1].replace(/[ .]/g,"")+"."+(match[2]??"00"));
 return Number.isFinite(n)&&n>0&&n<=100_000_000_000?n:null;
}
export function extractBzpFormalEvidence(normalizedText:string):NoticeFormalEvidence|null{
 if(normalizedText.length>512*1024)return null;
 const text=normalizedText.replace(/\s+/gu," ").trim(),f=blocks(text);
 const wadiumAnswer=yesNo(f,"6.4",/^Zamawiający wymaga (?:wniesienia )?wadium\s*[:.]?\s*/iu);
 // A negative fixed-choice answer with a 6.4 child field is not a
 // trustworthy declaration of no bid bond. Preserve uncertainty.
 const wadium=wadiumAnswer==="no"&&[...f.keys()].some(k=>k.startsWith("6.4."))?"unknown":wadiumAnswer;
 const security=yesNo(f,"6.5",/^Zamawiający wymaga zabezpieczenia należytego wykonania umowy\s*[:.]?\s*/iu);
 const participation=yesNo(f,"5.3",/^Warunki udziału w postępowaniu\s*[:.]?\s*/iu);
 const lots=yesNo(f,"4.1.8",/^Możliwe jest składanie ofert częściowych\s*[:.]?\s*/iu);
 const wadiumText=body(f,"6.4.1",/^Informacje dotyczące wadium\s*[:.]?\s*/iu);
 let wadiumAmount:number|null=null,wadiumQuote:NoticeExcerpt|null=null;
 if(wadium==="yes"&&lots==="no"&&wadiumText){
   const amounts=[...wadiumText.matchAll(currency)];
   const unique=new Set(amounts.map(money));
   // An exact positive single amount and explicit wadium prefix only; no
   // summing lots, no interpreting security, bid value or percentage.
   if(amounts.length>0&&unique.size===1&&!unique.has(null)&&!/(?:częś[ćci]|pakiet|zadani[aeu])\s*(?:nr\.?\s*)?\d|od\s+\d+\s*(?:do|[-–])\s*\d+/iu.test(wadiumText)){
     const m=amounts[0],left=wadiumText.slice(Math.max(0,m.index!-140),m.index);
     const prefix=/wadium\s+(?:(?:wymagane|wynosi|ustala się|wymaga się|o wartości|w kwocie|w wysokości)\s*){1,4}[:–-]?\s*$/iu.exec(left);
     if(prefix){wadiumAmount=money(m);wadiumQuote={field:"6.4.1",text:prefix[0].trim()+" "+m[0].trim(),fragment:true};}
   }
 }
 const qualifications:NoticeExcerpt[]=[];
 const q=body(f,"5.4",/^Nazwa i opis warunków udziału w postępowaniu\s*[:.]?\s*/iu);
 const proof=body(f,"5.7",/^Wykaz podmiotowych środków dowodowych na potwierdzenie spełniania warunków udziału w postępowaniu\s*[:.]?\s*/iu);
 if(participation!=="no"){
   // In a long condition block generic headings and explicit "no requirement"
   // often precede decisive technical thresholds. Keep the actual source
   // clause, including the scope immediately before its minimum value.
   const threshold=/\bwartoś(?:ci|ć)\s+(?:co najmniej|minimum|min\.)\s*[:–-]?\s*(?:[1-9]\d{0,2}(?:[ .]\d{3}){1,4}|[1-9]\d{0,11})(?:,\d{2})?\s*(?:PLN|zł(?:otych)?)(?:\s+(?:brutto|netto))?\b/iu;
   const amountClause=q&&quote("5.4",q,threshold,360,240);
   const experience=amountClause&&/\b(?:robot[ayąę] budowlan|robót budowlan|wykonał|wykonanych|referencj)/iu.test(amountClause.text)?amountClause:null;
   const reference=experience||(q&&quote("5.4",q,/referencj|wykaz (?:wykonanych )?robót|zdolności technicznej lub zawodowej|wykonał[ya]? (?:należycie|co najmniej)/iu))||(proof&&quote("5.7",proof,/referencj|wykaz (?:wykonanych )?robót|zdolności technicznej lub zawodowej|wykonał[ya]? (?:należycie|co najmniej)/iu));
   const manager=(q&&quote("5.4",q,/\bkierownik(?:a)?\s+budowy\s*[:–-]\s*(?:osob[ayę]\s+)?(?:posiadaj[aą]\w*|z\s+uprawnieniami)/iu,360,20))||(q&&quote("5.4",q,/uprawnie[ńn]|uprawnienia budowlane|kierownik[a-ząęłóśżź]* budowy/iu))||(proof&&quote("5.7",proof,/uprawnie[ńn]|uprawnienia budowlane|kierownik[a-ząęłóśżź]* budowy/iu));
   const extra=(q&&experience&&quote("5.4",q,/\bnie dopuszcza(?: się)? (?:możliwości )?sumowania wartości robót budowlanych\b/iu,360,15))||(q&&quote("5.4",q,/ubezpieczeni[ea]|polisa|odpowiedzialności cywilnej/iu))||(proof&&quote("5.7",proof,/ubezpieczeni[ea]|polisa|odpowiedzialności cywilnej/iu));
   for(const candidate of [reference,manager,extra])if(candidate&&!qualifications.some(x=>x.text===candidate.text))qualifications.push(candidate);
 }
 // Vision mention is a clue requiring confirmation, not a yes/no claim.
 const visitTerm=/wizj[ęaią] (?:lokaln[aąej]|w terenie)/iu;
 const visit=([
   ["5.11",body(f,"5.11",/^Wykaz innych wymaganych oświadczeń lub dokumentów\s*[:.]?\s*/iu)],
   ["4.2.2",body(f,"4.2.2",/^Krótki opis przedmiotu zamówienia\s*[:.]?\s*/iu)],
   ["3.6",body(f,"3.6",/^Wymagania techniczne i organizacyjne dotyczące korespondencji elektronicznej\s*[:.]?\s*/iu)]
 ] as const).map(([field,s])=>s?quote(field,s,visitTerm,280):null).find(Boolean)??null;
 // Only a complete, unique exact response, with no contradictory 6.4 subfield.
 const noField=f.get("6.4");
 const wadiumNoQuote=wadium==="no"&&noField?.length===1&&exactNoWadium.test(noField[0])&&![...f.keys()].some(k=>k.startsWith("6.4."))?noField[0]:null;
 const result={wadium,wadiumAmount,wadiumQuote,...(wadiumNoQuote&&{wadiumNoQuote}),participation,security,lots,qualifications,visit};
 return [wadium,participation,security,lots].some(x=>x!=="unknown")||qualifications.length||visit?result:null;
}
export function readNoticeFormalEvidence(raw:unknown):NoticeFormalEvidence|null{
 const v=obj(raw);
 if(!Object.keys(v).length)return null;
 const readQuote=(val:unknown,allowed:readonly NoticeExcerpt["field"][])=>{
  const x=obj(val),field=x.field as NoticeExcerpt["field"],text=x.text;
  return allowed.includes(field)&&typeof text==="string"&&text.trim()&&text.length<=360&&!privateCoordinates.test(text)&&typeof x.fragment==="boolean"?{field,text,fragment:x.fragment}:null;
 };
 const wadium=flag(v.wadium),lots=flag(v.lots),wadiumQuote=readQuote(v.wadiumQuote,["6.4.1"]);
 const quoteAmounts=wadiumQuote?[...wadiumQuote.text.matchAll(currency)].map(money):[];
 const amount=wadium==="yes"&&lots==="no"&&wadiumQuote&&typeof v.wadiumAmount==="number"&&v.wadiumAmount>0&&v.wadiumAmount<=100_000_000_000&&Number.isFinite(v.wadiumAmount)&&quoteAmounts.length===1&&quoteAmounts[0]===v.wadiumAmount?v.wadiumAmount:null;
 const qualifications=Array.isArray(v.qualifications)?v.qualifications.slice(0,3).map(x=>readQuote(x,["5.4","5.7"])).filter((x):x is NoticeExcerpt=>x!==null):[];
 const wadiumNoQuote=wadium==="no"&&v.wadiumAmount===null&&v.wadiumQuote===null&&typeof v.wadiumNoQuote==="string"&&v.wadiumNoQuote.length<=100&&exactNoWadium.test(v.wadiumNoQuote)?v.wadiumNoQuote:null;
 const result={wadium,lots,wadiumAmount:amount,wadiumQuote:amount!==null?wadiumQuote:null,...(wadiumNoQuote&&{wadiumNoQuote}),participation:flag(v.participation),security:flag(v.security),qualifications,visit:readQuote(v.visit,["5.11","4.2.2","3.6"])};
 return [result.wadium,result.participation,result.security,result.lots].some(x=>x!=="unknown")||qualifications.length||result.visit?result:null;
}
