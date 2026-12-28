import {classifyTenderIndustries,INDUSTRY_CATALOG,type TenderIndustry} from "./industries";
import {reviewSubcontractScope,type Trade} from "./subcontract-scope";
import {collectLocalDocumentPassages} from "./local-document-semantic";
import {chatDocumentLink,type ChatDocument,chatDocumentVersion} from "./document-chat";
export const PFU_MAX_PAGES=5,PFU_MAX_CHARS=4000,PFU_TIMEOUT_MS=20000,PFU_MAX_QUOTES=24;
export type PfuPage={page:number;text:string;truncated:boolean};
export type PfuPreview={name:string;sha256:string;pageCount:number;pages:PfuPage[]};
export type ScopeKind="works"|"design_or_supply"|"restriction"|"mention";
export type ScopeEvidence={id:string;quote:string;offset:number;page:number|null;kind:ScopeKind;industries:TenderIndustry[];title:string;version:number|null;sourceUrl:string|null;documentId?:string;sha256?:string};
const fold=(s:string)=>s.toLocaleLowerCase("pl").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const pfuTitle=(title:string)=>/\bpfu\b|\bprogram\w* funkcjonalno[\s-]*uzytkow\w*/u.test(fold(title));
const works=/\b(?:wykon\w*|budow\w*|przebudow\w*|rozbudow\w*|moderniz\w*|robot\w*|montaz\w*|wymian\w*|remont\w*|uloz\w*|ukladan\w*|demontaz\w*)\b/u;
const restriction=/\b(?:nie\s+\w+|bez\s+\w+|wyklucz\w*|wylacz\w*|poza zakresem|odrebn\w* postepowan\w*|istniejac\w*|referencj\w*|warun\w* udzialu|doswiadczen\w*|kryteri\w*|zakaz\w*|niezbed\w*)\b/u;
const planning=/\b(?:projekt\w*|zaprojekt\w*|opracow\w*|dokumentacj\w*|dostaw\w*|zakup\w*)\b/u;
const combined=/\b(?:zaprojektuj|projekt\w*|zaprojekt\w*)\s+i\s+(?:wybuduj|wykon\w*|budow\w*)\b|\b(?:z|i|wraz z)\s+(?:montaz\w*|instalacj\w*|wykon\w* robot\w*)\b/u;
const tradeMap:Record<Trade,TenderIndustry>={construction:"construction",sanitary:"sanitary",electrical:"electrical",hvac:"hvac",telecom:"telecom",earthwork:"small_road"};
const hints:Partial<Record<TenderIndustry,RegExp>>={sanitary:/\b(?:kanalizacj\w*|wodociag\w*|przepompown\w*|hydrant\w*|sanitarn\w*|odwodnien\w*)\b/u,electrical:/\b(?:rozdzielnic\w*|oswietlen\w*|elektrycz\w*|uziemien\w*)\b/u,hvac:/\b(?:wentylacj\w*|klimatyzacj\w*|pomp\w* ciepl\w*|kotlown\w*|ogrzewan\w*)\b/u,telecom:/\b(?:swiatlowod\w*|teletechn\w*|telekomunik\w*|kanalizacj\w* kablow\w*)\b/u,construction:/\b(?:fundament\w*|dach\w*|elewacj\w*|strop\w*|budyn\w*|zbrojen\w*|tynk\w*)\b/u,small_road:/\b(?:wykop\w*|robot\w* ziemn\w*|kostk\w* brukow\w*|chodnik\w*|korytow\w*)\b/u};
export const SCOPE_KIND_LABELS:Record<ScopeKind,string>={works:"Przesłanka robót",design_or_supply:"Projekt / dostawa — sprawdź montaż",restriction:"Kontekst / ograniczenie — sprawdź",mention:"Sama wzmianka — nie potwierdza robót"};
/** The user's explicit page selection. No automatic document traversal. */
export function parsePfuPages(raw:string):number[]|null{
 if(raw.length>30||!/^\s*\d{1,3}(?:\s*[,;]\s*\d{1,3}){0,4}\s*$/.test(raw))return null;
 const nums=raw.trim().split(/[,;]/).map(Number);return nums.every(n=>n>=1&&n<=200)&&new Set(nums).size===nums.length?nums:null;
}
export function decodePfuWorker(data:unknown,expected:number[]):{pageCount:number;pages:PfuPage[]}|null{
 if(!data||typeof data!=="object")return null;const d=data as {pageCount?:unknown;pages?:unknown};
 if(typeof d.pageCount!=="number"||!Number.isInteger(d.pageCount)||d.pageCount<1||d.pageCount>200||!Array.isArray(d.pages)||d.pages.length!==expected.length)return null;
 const count=d.pageCount,rows=d.pages as PfuPage[];if(rows.some((p,i)=>!p||p.page!==expected[i]||p.page>count||typeof p.text!=="string"||p.text.length>PFU_MAX_CHARS||typeof p.truncated!=="boolean"))return null;
 return {pageCount:d.pageCount,pages:rows};
}
export function classifyScopeQuote(quote:string):{industries:TenderIndustry[];kind:ScopeKind}|null{
 const n=fold(quote),direct=classifyTenderIndustries({title:quote}).filter(i=>i!=="design"),fromHints=Object.entries(hints).filter(([k,re])=>!(k==="sanitary"&&/\bkanalizacj\w* kablow\w*/u.test(n))&&re.test(n)).map(([k])=>k as TenderIndustry);
 // Reuse existing scoped trade extraction only for positive passages; never qualify a bid from this result.
 const trade=reviewSubcontractScope({notes:quote}).evidence.map(r=>tradeMap[r.trade]);
 const industries=[...new Set([...direct,...fromHints,...trade])];if(!industries.length)return null;
 const kind:ScopeKind=restriction.test(n)?"restriction":planning.test(n)&&!combined.test(n)?"design_or_supply":works.test(n)?"works":"mention";
 return {industries,kind};
}
type Base=Omit<ScopeEvidence,"id"|"quote"|"offset"|"kind"|"industries">;
function quoteSpans(text:string){const result:{quote:string;offset:number}[]=[];
 let suppress=false;for(const m of text.matchAll(/[^\r\n]+/gu)){const line=m[0];const heading=/:\s*$/.test(line);if(heading)suppress=restriction.test(fold(line))||planning.test(fold(line));else if(suppress){if(/^\s*(?:\d+[.)]|[-–•])/.test(line))continue;suppress=false;continue;}for(const sub of line.matchAll(/[^.!?;]+(?:[.!?;]+|$)/gu)){const quote=sub[0].trim();if(quote.length<10||quote.length>500)continue;result.push({quote,offset:m.index!+sub.index!+sub[0].indexOf(quote)});if(result.length>=240)return result;}}
 return result;
}
function indexText(text:string,base:Base,prefix:string){return quoteSpans(text).flatMap(({quote,offset})=>{const c=classifyScopeQuote(quote);return c?[{...base,...c,quote,offset,id:`${prefix}:${offset}`}]:[];});}
export function indexPfuPreview(preview:PfuPreview,sourceUrl:string|null){const rows=preview.pages.flatMap(p=>indexText(p.text,{title:preview.name,version:null,page:p.page,sourceUrl:chatDocumentLink(sourceUrl),sha256:preview.sha256},`local:${p.page}`));return limit(rows);}
function limit(rows:ScopeEvidence[]){const ordered=rows.sort((a,b)=>({works:0,restriction:1,design_or_supply:2,mention:3}[a.kind]-{works:0,restriction:1,design_or_supply:2,mention:3}[b.kind]));return {rows:ordered.slice(0,PFU_MAX_QUOTES),omitted:Math.max(0,rows.length-PFU_MAX_QUOTES)};}
/** Already authorized case excerpts only. Latest uniquely versioned PFU records, no guessed page numbers. */
export function indexSavedPfu(docs:readonly ChatDocument[]){
 const pfu=docs.slice(0,75).filter(d=>pfuTitle(d.title)),groups=new Map<string,ChatDocument[]>();
 for(const d of pfu){const k=d.title.trim();groups.set(k,[...(groups.get(k)??[]),d]);}
 const current:ChatDocument[]=[];let ambiguous=0;
 for(const list of groups.values()){const numbered=list.map(d=>chatDocumentVersion(d));if(list.length>1&&numbered.some(x=>x===null)){ambiguous++;continue;}const max=Math.max(...numbered.map(v=>v??0)),latest=list.filter(d=>(chatDocumentVersion(d)??0)===max);if(latest.length!==1){ambiguous++;continue;}current.push(latest[0]);}
 const result:ScopeEvidence[]=[];
 for(const d of current){const raw=d.content_excerpt??"";
  // Our minimal accepted excerpt format separately carries original PDF digest and exact page numbers (up to 200).
  const header=raw.match(/^\[PFU: lokalny wyciąg natywny; SHA-256 PDF: ([a-f0-9]{64}); wybrane cytaty; wymaga weryfikacji\]\n/);
  if(header){for(const m of raw.matchAll(/^\[Strona PDF ([1-9]\d{0,2}); offset (\d{1,5})\]\n([^\r\n]{10,500})$/gm)){const page=Number(m[1]),offset=Number(m[2]),quote=m[3],c=classifyScopeQuote(quote);if(page<=200&&offset<PFU_MAX_CHARS&&c)result.push({...c,id:`${d.id}:${page}:${offset}`,quote,offset,page,title:d.title,version:chatDocumentVersion(d),sourceUrl:chatDocumentLink(d.source_url),documentId:d.id,sha256:header[1]});}continue;}
  for(const p of collectLocalDocumentPassages([d]).passages){for(const q of indexText(p.quote,{title:p.title,version:p.version,page:p.pageLabel??null,sourceUrl:p.sourceUrl,documentId:p.documentId},p.id))result.push({...q,offset:p.offset+q.offset,id:`${d.id}:${p.offset+q.offset}`});}
 }
 return {...limit(result),documents:current.length,ambiguous,recordLimit:docs.length>=75};
}
export function pfuEvidenceDocument(preview:PfuPreview,selected:readonly ScopeEvidence[],url:string|null){
 if(!selected.length||selected.length>PFU_MAX_QUOTES||new Set(selected.map(e=>e.id)).size!==selected.length||!/^[a-f0-9]{64}$/.test(preview.sha256))return null;
 const valid=indexPfuPreview(preview,url).rows;for(const e of selected)if(!valid.some(x=>x.id===e.id&&x.quote===e.quote&&x.offset===e.offset&&x.page===e.page&&x.sha256===e.sha256))return null;
 const title=`PFU — kwalifikacja wstępna — ${preview.name}`.slice(0,250);
 return {title,source_url:chatDocumentLink(url),content_excerpt:`[PFU: lokalny wyciąg natywny; SHA-256 PDF: ${preview.sha256}; wybrane cytaty; wymaga weryfikacji]\n`+selected.map(e=>`[Strona PDF ${e.page}; offset ${e.offset}]\n${e.quote}`).join("\n")};
}
export function industryNames(v:readonly TenderIndustry[]){return v.map(i=>INDUSTRY_CATALOG[i]).join(" · ");}
