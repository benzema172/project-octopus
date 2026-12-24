import {chatDocumentVersion,chatDocumentLink,type ChatDocument} from "./document-chat";

export const TECHNICAL_DOCUMENT_LIMIT=60;
export const TECHNICAL_CHAR_LIMIT=16000;
export const TECHNICAL_ROW_LIMIT=60;
const labels={dn:"Średnica nominalna DN",pn:"Ciśnienie nominalne PN",length:"Długość",width:"Szerokość",height:"Wysokość",thickness:"Grubość",quantity:"Ilość",area:"Powierzchnia",volume:"Objętość"} as const;
type Parameter=keyof typeof labels;
const parameter:Record<string,Parameter>={dn:"dn",pn:"pn","długość":"length","szerokość":"width","wysokość":"height","grubość":"thickness","ilość":"quantity","powierzchnia":"area","objętość":"volume"};
const normalize=(s:string)=>s.normalize("NFC").toLocaleLowerCase("pl-PL").replace(/\s+/gu," ").trim();
const rowPattern=/^(.{3,140}?)\s*(?:\||[–—]|\s-\s|:)\s*(DN|PN|długość|szerokość|wysokość|grubość|ilość|powierzchnia|objętość)\s*[:=]?\s*(\d{1,8}(?:[,.]\d{1,4})?)\s*(mm|cm|m²|m2|m³|m3|m|szt\.?|bar)?\s*$/iu;
export type TechnicalEvidence={documentId:string;title:string;version:number;sourceUrl:string|null;page?:number;line:number;offset:number;quote:string;subject:string;parameter:Parameter;value:string;unit:string;canonical:number};
export type TechnicalRow={key:string;subject:string;parameter:string;state:"difference"|"agreement"|"ambiguous";evidence:TechnicalEvidence[];evidenceCount:number};
const nativeHeader=/^\[Wyciąg z lokalnego pliku; SHA-256: [a-f0-9]{64};/;
const ocrHeader=/^\[Wyciąg OCR strony ([1-9]|1\d|20)\/([1-9]|1\d|20); SHA-256(?: oryginału)?: [a-f0-9]{64};/;
const localOcr=/^\[Wyciąg OCR: strona ([1-9]\d{0,2})\/([1-9]\d{0,2}) \(z PDF\); SHA-256 PDF: [a-f0-9]{64}; PDFium i Tesseract lokalnie \(pol\+eng\);/;
function extract(d:ChatDocument,version:number){
 const raw=d.content_excerpt??"",native=nativeHeader.test(raw)&&/\.pdf$/i.test(d.title);
 const header=ocrHeader.exec(raw)??localOcr.exec(raw);
 const marker=/^\[Strona ([1-9]|1\d|20)\][\t ]*\r?$/gm;
 const pages=native?[...raw.matchAll(marker)]:[];
 const ordered=pages.every((m,i)=>i===0||Number(m[1])>Number(pages[i-1][1]));
 let page=header&&Number(header[1])<=Number(header[2])&&Number(header[2])<=200?Number(header[1]):undefined;
 const evidence:TechnicalEvidence[]=[];let line=0,offset=0;
 for(const part of raw.split("\n")){
  line++;const start=offset;offset+=part.length+1;
  if(start>=TECHNICAL_CHAR_LIMIT)break;
  // Do not compare a partially cut line or long wrapped paragraph.
  if(start+part.length>TECHNICAL_CHAR_LIMIT||part.length>240||(raw.length>=TECHNICAL_CHAR_LIMIT&&start+part.length>=TECHNICAL_CHAR_LIMIT))continue;
  const quote=part.trim(),mPage=native?quote.match(/^\[Strona ([1-9]|1\d|20)\]$/):null;
  if(mPage){page=ordered?Number(mPage[1]):undefined;continue;}
  const m=rowPattern.exec(quote);if(!m)continue;
  const subject=m[1].trim(),kind=parameter[normalize(m[2])],unit=normalize(m[4]??""),value=m[3],number=Number(value.replace(",","."));
  // Generic labels and dimensions of different objects are not matched. A stable,
  // explicit alphanumeric identifier in the subject is necessary for auto matching.
  if(!/\p{L}/u.test(subject)||!/(?:\d|\s[A-Z]{1,3}$)/u.test(subject)||/[\[\]<>|;=]/u.test(subject)||/\b(?:lub|albo|wariant|opcjonalnie|minimum|maksimum|od|do|około|nie)\b/iu.test(subject)||!Number.isFinite(number)||number<=0)continue;
  let canonical:number;
  if(kind==="dn"||kind==="pn"){if(unit)continue;canonical=number;}
  else if(kind==="quantity"){if(!/^szt\.?$/.test(unit)||!Number.isInteger(number))continue;canonical=number;}
  else if(kind==="area"||kind==="volume"){if(kind==="area"?!/^m[²2]$/.test(unit):!/^m[³3]$/.test(unit))continue;canonical=number;}
  else {if(!["mm","cm","m"].includes(unit))continue;canonical=number*({mm:1,cm:10,m:1000} as Record<string,number>)[unit];}
  canonical=Math.round(canonical*1e4)/1e4;
  evidence.push({documentId:d.id,title:d.title,version,sourceUrl:chatDocumentLink(d.source_url),...(page===undefined?{}:{page}),line,offset:start+part.indexOf(quote),quote,subject,parameter:kind,value,unit,canonical});
 }
 return evidence;
}
export function analyzeTechnicalContradictions(documents:readonly ChatDocument[]){
 // Fail closed on ambiguous current versions. Keep only the unique newest
 // revision of each exact normalized title, not older revisions or ties.
 const grouped=new Map<string,ChatDocument[]>();const ids=new Set<string>();let duplicate=0;
 for(const d of documents.slice(0,TECHNICAL_DOCUMENT_LIMIT)){
  if(!d.id||!d.title.trim()||ids.has(d.id)){duplicate++;continue;}ids.add(d.id);
  const title=normalize(d.title),list=grouped.get(title)??[];list.push(d);grouped.set(title,list);
 }
 let ambiguousVersions=0,readable=0,missing=0,truncated=0,extracted=0;const groups=new Map<string,TechnicalEvidence[]>();
 for(const list of grouped.values()){
  const numbered=list.map(d=>({d,v:chatDocumentVersion(d)}));
  if(numbered.some(x=>x.v===null)||!numbered.length){ambiguousVersions++;continue;}
  const latest=Math.max(...numbered.map(x=>x.v!)),current=numbered.filter(x=>x.v===latest);
  if(current.length!==1){ambiguousVersions++;continue;}
  const {d}=current[0];if(!d.content_excerpt?.trim()){missing++;continue;}readable++;
  if(d.content_excerpt.length>=TECHNICAL_CHAR_LIMIT)truncated++;
  for(const item of extract(d,latest)){
   extracted++;const key=normalize(item.subject)+"\u0000"+item.parameter;const group=groups.get(key)??[];group.push(item);groups.set(key,group);
  }
 }
 const rows:TechnicalRow[]=[];let singleSource=0;
 for(const [key,items] of groups){
  const per=new Map<string,Set<number>>();
  for(const item of items){const set=per.get(item.documentId)??new Set<number>();set.add(item.canonical);per.set(item.documentId,set);}
  if(per.size<2){singleSource++;continue;}
  const state=[...per.values()].some(s=>s.size>1)?"ambiguous":new Set(items.map(x=>x.canonical)).size>1?"difference":"agreement";
  // A repeated quote is not extra evidence; preserve at least one per distinct
  // document/value before imposing the per-row display cap.
  const seen=new Set<string>(),unique=items.filter(x=>{const k=x.documentId+"\u0000"+x.canonical;if(seen.has(k))return false;seen.add(k);return true;});
  const values=new Set<number>();const first=unique.filter(x=>{if(values.has(x.canonical))return false;values.add(x.canonical);return true;});
  const ordered=[...first,...unique.filter(x=>!first.includes(x))];
  rows.push({key,subject:items[0].subject,parameter:labels[items[0].parameter],state,evidence:ordered.slice(0,12),evidenceCount:unique.length});
 }
 rows.sort((a,b)=>({difference:0,ambiguous:1,agreement:2}[a.state]-{difference:0,ambiguous:1,agreement:2}[b.state])||a.subject.localeCompare(b.subject,"pl"));
 return {rows:rows.slice(0,TECHNICAL_ROW_LIMIT),rowCount:rows.length,differences:rows.filter(r=>r.state==="difference").length,ambiguous:rows.filter(r=>r.state==="ambiguous").length,agreements:rows.filter(r=>r.state==="agreement").length,readable,missing,ambiguousVersions,duplicate,truncated,extracted,singleSource,capped:documents.length>TECHNICAL_DOCUMENT_LIMIT||rows.length>TECHNICAL_ROW_LIMIT};
}
