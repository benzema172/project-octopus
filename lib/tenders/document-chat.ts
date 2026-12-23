/** Extractive document question answering: never generate unsupported claims or page numbers. */
export type ChatDocument = {id:string;title:string;version?:number|string|null;source_url?:string|null;content_excerpt?:string|null};
export type DocumentCitation={id:number;documentId:string;title:string;version:number|null;sourceUrl:string|null;quote:string;offset:number;score:number;pageLabel?:number};
export const CHAT_DOCUMENT_LIMIT=75, CHAT_QUESTION_LIMIT=500;
export const CHAT_MAX_DOCUMENT_CHARS=20_000;
const MAX_DOCUMENT_CHARS=CHAT_MAX_DOCUMENT_CHARS, MAX_CITATIONS=8, MAX_QUOTE=400;
const stop=new Set("jaki jaka jakie jak czy co gdzie kiedy ile dla oraz tego tym nie jest są ma być może proszę podaj dokument dokumentacja przetarg zamówienia wymagania o w z na do i a lub".split(" "));
const words=(s:string)=>s.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l").match(/[\p{L}\p{N}]+/gu)??[];
const ignored=new Set([...stop].flatMap(words));
const terms=(s:string)=>[...new Set(words(s).filter(x=>x.length>=3&&!ignored.has(x)).map(x=>x.length>=6?x.slice(0,5):x))];
export function chatDocumentLink(s:unknown){try{const u=new URL(String(s));return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export function chatDocumentVersion(d:ChatDocument){const n=typeof d.version==="string"&&/^\d+$/.test(d.version)?Number(d.version):d.version;return typeof n==="number"&&Number.isSafeInteger(n)&&n>=0?n:null;}
export function currentChatDocuments(docs:readonly ChatDocument[]){
  const groups=new Map<string,ChatDocument[]>();
  for(const d of docs.slice(0,CHAT_DOCUMENT_LIMIT)){if(!d.id||!d.title)continue;const key=d.title.trim();const list=groups.get(key)??[];list.push(d);groups.set(key,list);}
  // Highest recorded version of identical title, keeping ties/unknown versions as visible evidence.
  return [...groups.values()].flatMap(list=>{const numbers=list.map(chatDocumentVersion).filter((n):n is number=>n!==null);const max=numbers.length?Math.max(...numbers):null;return list.filter(d=>chatDocumentVersion(d)===null||chatDocumentVersion(d)===max);});
}
export function searchDocumentExcerpts(question:string,docs:readonly ChatDocument[],limitReached=false){
  const wanted=terms(question).slice(0,30),current=currentChatDocuments(docs);
  const findings:Omit<DocumentCitation,"id">[]=[];
  let readable=0,truncated=0;
  for(const d of current){const raw=d.content_excerpt;if(typeof raw!=="string"||!raw.trim())continue;readable++;if(raw.length>MAX_DOCUMENT_CHARS)truncated++;
    const excerpt=raw.slice(0,MAX_DOCUMENT_CHARS);
    // Only the stored extraction's explicit page markers; never infer a page from the offset.
    const nativePdf=/^\[Wyciąg z lokalnego pliku; SHA-256: [a-f0-9]{64};/.test(excerpt)&&/\.pdf$/i.test(d.title);
    const ocrHeader=excerpt.match(/^\[Wyciąg OCR strony ([1-9]|1\d|20)\/([1-9]|1\d|20); SHA-256(?: oryginału)?: [a-f0-9]{64};/);
    const localPdfOcr=excerpt.match(/^\[Wyciąg OCR: strona ([1-9]\d{0,2})\/([1-9]\d{0,2}) \(z PDF\); SHA-256 PDF: [a-f0-9]{64}; PDFium i Tesseract lokalnie \(pol\+eng\);/);
    const ocr=ocrHeader??localPdfOcr;
    let pageLabel=ocr&&Number(ocr[1])<=Number(ocr[2])&&Number(ocr[2])<=200?Number(ocr[1]):undefined;
    if(nativePdf)pageLabel=undefined;
    // Split paragraphs into exact, contiguous chunks, retaining original character offsets.
    for(const match of excerpt.matchAll(/[^\r\n]+/gu)){
      const line=match[0];const marker=nativePdf?line.match(/^\[Strona ([1-9]|1\d|20)\]$/):null;
      if(marker){const next=Number(marker[1]);pageLabel=pageLabel===undefined||next>pageLabel?next:undefined;continue;}
      if(match.index===0&&(nativePdf||ocr))continue;
      for(let p=0;p<line.length;){
        let end=Math.min(p+MAX_QUOTE,line.length);if(end<line.length){const boundary=line.lastIndexOf(" ",end);if(boundary>p+MAX_QUOTE/2)end=boundary;}
        const chunk=line.slice(p,end),quote=chunk.trim(),offset=(match.index??0)+p+chunk.indexOf(quote);
        p=end;while(p<line.length&&/\s/u.test(line[p]))p++;
        if(quote.length<5)continue;const hay=terms(quote);const hits=wanted.filter(t=>hay.includes(t)).length;
        if(!hits)continue;findings.push({documentId:d.id,title:d.title,version:chatDocumentVersion(d),sourceUrl:chatDocumentLink(d.source_url),quote,offset,score:hits,...(pageLabel!==undefined?{pageLabel}:{})});
      }
    }
  }
  findings.sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title,"pl")||a.offset-b.offset);
  const seen=new Set<string>();
  const citations=findings.filter(x=>{const key=x.documentId+"\0"+x.quote;if(seen.has(key))return false;seen.add(key);return true;}).slice(0,MAX_CITATIONS).map((x,i)=>({...x,id:i+1}));
  return {citations,coverage:{records:Math.min(docs.length,CHAT_DOCUMENT_LIMIT),currentRecords:current.length,readable,truncated,limitReached:limitReached||docs.length>CHAT_DOCUMENT_LIMIT,matched:findings.length}};
}
