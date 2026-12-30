import {CHAT_DOCUMENT_LIMIT,CHAT_MAX_DOCUMENT_CHARS,chatDocumentLink,chatDocumentVersion,currentChatDocuments,type ChatDocument} from "./document-chat";
import type {SemanticRow} from "./local-semantic";

export const LOCAL_DOCUMENT_PASSAGE_LIMIT=1200;
export const LOCAL_DOCUMENT_QUOTE_LIMIT=400;
export const LOCAL_DOCUMENT_RESULT_LIMIT=12;

export type LocalDocumentPassage={
 id:string;documentId:string;title:string;version:number|null;sourceUrl:string|null;
 quote:string;offset:number;pageLabel?:number;
};
type PassageWithoutId=Omit<LocalDocumentPassage,"id">;
type Section={start:number;end:number;pageLabel?:number};
export type LocalDocumentCoverage={
 records:number;currentRecords:number;readable:number;documentsWithPassages:number;representedDocuments:number;
 truncated:number;documentLimitReached:boolean;duplicateRecords:number;totalPassages:number;selectedPassages:number;passageLimitReached:boolean;
};
export type LocalDocumentSelection={passages:LocalDocumentPassage[];coverage:LocalDocumentCoverage};
const pageMarker=/^(?:\[Strona ([1-9]\d{0,2})\][\t ]*\r?$|PDF strona ([1-9]\d{0,2})[\t ]+[–—-][\t ]+)/gm;
const pageNumber=(m:RegExpMatchArray)=>Number(m[1]??m[2]);
const nativeHeader=/^\[Wyciąg z lokalnego pliku; SHA-256: [a-f0-9]{64};/;
const ocrHeader=/^\[Wyciąg OCR strony ([1-9]|1\d|20)\/([1-9]|1\d|20); SHA-256(?: oryginału)?: [a-f0-9]{64};/;
const localPdfOcr=/^\[Wyciąg OCR: strona ([1-9]\d{0,2})\/([1-9]\d{0,2}) \(z PDF\); SHA-256 PDF: [a-f0-9]{64}; PDFium i Tesseract lokalnie \(pol\+eng\);/;
function sections(d:ChatDocument,raw:string):Section[]{
 const native=nativeHeader.test(raw)&&/\.pdf$/i.test(d.title);
 const recognizedHeader=nativeHeader.test(raw)||/^\[Wyciąg OCR(?: strony |:)/.test(raw);
 const firstLineEnd=recognizedHeader?raw.indexOf("\n"):-1;
 if(recognizedHeader&&firstLineEnd===-1)return [];
 const start=recognizedHeader?firstLineEnd+1:0;
 if(native){
   const markers=[...raw.matchAll(pageMarker)].filter(m=>m.index!>=start);
   // Native imports may contain selected physical pages above 20. Require
   // a bounded, increasing sequence and retain the exact heading after the marker.
   const strictlyIncreasing=markers.every((m,i)=>pageNumber(m)<=200&&(i===0||pageNumber(m)>pageNumber(markers[i-1])));
   const result:Section[]=[];let from=start,label:number|undefined;
   for(const marker of markers){
     const idx=marker.index!;
     if(idx>from)result.push({start:from,end:idx,...(label!==undefined?{pageLabel:label}:{})});
     // The page marker itself isn't an evidentiary quote. Retain the exact source offset.
     from=idx+marker[0].length;
     if(raw[from]==="\n")from++;
     label=strictlyIncreasing?pageNumber(marker):undefined;
   }
   if(from<raw.length)result.push({start:from,end:raw.length,...(label!==undefined?{pageLabel:label}:{})});
   return result;
 }
 const ocr=ocrHeader.exec(raw)??localPdfOcr.exec(raw);
 const label=ocr&&Number(ocr[1])<=Number(ocr[2])&&Number(ocr[2])<=200?Number(ocr[1]):undefined;
 return [{start,end:raw.length,...(label===undefined?{}:{pageLabel:label})}];
}
/** Resolve a quote contained in one recorded page even when it crosses a
 * semantic chunk boundary. Never guess a page from a title or a partial match. */
export function localDocumentPageAt(d:ChatDocument,offset:number,quote:string):number|null{
 const raw=d.content_excerpt?.slice(0,CHAT_MAX_DOCUMENT_CHARS);
 if(typeof raw!=="string"||!Number.isSafeInteger(offset)||offset<0||!quote||raw.slice(offset,offset+quote.length)!==quote)return null;
 return sections(d,raw).find(s=>s.start<=offset&&offset+quote.length<=s.end)?.pageLabel??null;
}
function passagesForDocument(d:ChatDocument,raw:string):PassageWithoutId[]{
 const result:PassageWithoutId[]=[];
 const version=chatDocumentVersion(d),sourceUrl=chatDocumentLink(d.source_url);
 for(const section of sections(d,raw)){
  let pos=section.start;
  while(pos<section.end){
   while(pos<section.end&&/\s/u.test(raw[pos]))pos++;
   if(pos>=section.end)break;
   let end=Math.min(pos+LOCAL_DOCUMENT_QUOTE_LIMIT,section.end);
   if(end<section.end){
    // Favor a complete sentence or line near the end, then a word boundary.
    const min=pos+Math.floor(LOCAL_DOCUMENT_QUOTE_LIMIT*.6);
    let fallback=-1,sentence=-1;
    for(let i=end-1;i>=min;i--){
      if(fallback===-1&&/\s/u.test(raw[i]))fallback=i;
      if(raw[i]==="\n"||(/[.!?;]$/u.test(raw[i])&&/\s/u.test(raw[i+1]??""))){sentence=i+1;break;}
    }
    if(sentence>pos)end=sentence;
    else if(fallback>pos)end=fallback;
    // Do not divide a Unicode surrogate pair at a hard boundary.
    if(/[\uD800-\uDBFF]/.test(raw[end-1])&&/[\uDC00-\uDFFF]/.test(raw[end]??"")&&end>pos+1)end--;
   }
   const quote=raw.slice(pos,end).trimEnd();
   if(quote.length>=5&&/\p{L}|\p{N}/u.test(quote)){
      result.push({documentId:d.id,title:d.title,version,sourceUrl,quote,offset:pos,...(section.pageLabel===undefined?{}:{pageLabel:section.pageLabel})});
   }
   pos=end;
  }
 }
 return result;
}
/** Only the document records already read for this case. No fetch, no query,
 * no persistence. Round-robin allocation avoids the longest document consuming
 * the entire shared budget before a later file is represented. */
export function collectLocalDocumentPassages(docs:readonly ChatDocument[]):LocalDocumentSelection{
 const seen=new Set<string>(),unique:ChatDocument[]=[];let duplicateRecords=0;
 for(const d of docs.slice(0,CHAT_DOCUMENT_LIMIT)){
  if(typeof d.id!=="string"||!d.id||typeof d.title!=="string"||!d.title.trim())continue;
  if(seen.has(d.id)){duplicateRecords++;continue;}seen.add(d.id);unique.push(d);
 }
 const current=currentChatDocuments(unique),groups:PassageWithoutId[][]=[];
 let readable=0,truncated=0,totalPassages=0;
 for(const d of current){
   const raw=d.content_excerpt;if(typeof raw!=="string"||!raw.trim())continue;
   readable++;if(raw.length>CHAT_MAX_DOCUMENT_CHARS)truncated++;
   const found=passagesForDocument(d,raw.slice(0,CHAT_MAX_DOCUMENT_CHARS));
   if(found.length){groups.push(found);totalPassages+=found.length;}
 }
 const selected:LocalDocumentPassage[]=[];const represented=new Set<string>();
 for(let depth=0;selected.length<Math.min(totalPassages,LOCAL_DOCUMENT_PASSAGE_LIMIT);depth++){
   let found=false;
   for(const group of groups){
     const item=group[depth];if(!item)continue;found=true;
     selected.push({...item,id:String(selected.length+1)});represented.add(item.documentId);
     if(selected.length>=LOCAL_DOCUMENT_PASSAGE_LIMIT)break;
   }
   if(!found)break;
 }
 return {passages:selected,coverage:{records:Math.min(docs.length,CHAT_DOCUMENT_LIMIT),currentRecords:current.length,readable,documentsWithPassages:groups.length,representedDocuments:represented.size,
  truncated,documentLimitReached:docs.length>=CHAT_DOCUMENT_LIMIT,duplicateRecords,totalPassages,selectedPassages:selected.length,passageLimitReached:totalPassages>selected.length}};
}

/** Scores are from the Worker; the displayed quote, file, page and offset
 * must come from local exact passages, never model-provided text. */
export function rankLocalDocumentCitations(selection:LocalDocumentSelection,rows:readonly SemanticRow[]){
 const byId=new Map(selection.passages.map(p=>[p.id,p]));
 const used=new Set<string>();
 const ranked=rows.flatMap(row=>{
   const passage=byId.get(row.id);
   if(!passage||!Number.isFinite(row.score)||row.score< -1||row.score>1||used.has(row.id))return [];
   used.add(row.id);
   return [{...passage,score:row.score}];
 }).sort((a,b)=>b.score-a.score||Number(a.id)-Number(b.id));
 const quoteKeys=new Set<string>();
 const distinct=ranked.filter(p=>{const key=p.documentId+"\0"+(p.pageLabel??"?")+"\0"+p.quote;if(quoteKeys.has(key))return false;quoteKeys.add(key);return true;});
 return {vectorCount:ranked.length,distinctCount:distinct.length,citations:distinct.slice(0,LOCAL_DOCUMENT_RESULT_LIMIT)};
}

/** Source-identity deduplication for independent ranking scores, whose numeric
 * ranges must not be conflated. Preserve already-ranked order and exact IDs. */
export function distinctLocalDocumentRows(selection:LocalDocumentSelection,rows:readonly SemanticRow[]):SemanticRow[]{
 const byId=new Map(selection.passages.map(p=>[p.id,p])),keys=new Set<string>();
 return rows.filter(row=>{const p=byId.get(row.id);if(!p||!Number.isFinite(row.score))return false;const key=p.documentId+"\0"+(p.pageLabel??"?")+"\0"+p.quote;if(keys.has(key))return false;keys.add(key);return true;});
}
