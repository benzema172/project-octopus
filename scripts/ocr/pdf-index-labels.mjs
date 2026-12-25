// Native text only: one local PDFium document for a bounded set of pages.
// No rasterisation, no OCR, external requests or execution of PDF JavaScript.
import {PDFiumLibrary} from './pdfium-browser.mjs';
import {extractPdfLabels} from './pdf-labels.mjs';
import {pdfRasterGeometry} from './pdf-geometry.mjs';
let started=false;
const MAX_INPUT=10*1024*1024,MAX_PAGES=200,MAX_BATCH=24,MAX_LABELS=2400,MAX_CHARS=100000;
self.onmessage=async({data})=>{
 if(started)return;started=true;
 let library,doc,page;
 try{
  const {bytes,pages}=data??{};
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<8||bytes.byteLength>MAX_INPUT||
   !Array.isArray(pages)||!pages.length||pages.length>MAX_BATCH||new Set(pages).size!==pages.length||pages.some(n=>!Number.isInteger(n)||n<1||n>MAX_PAGES))throw Error('input');
  if(new Uint8Array(bytes,0,5).some((x,i)=>x!==[37,80,68,70,45][i]))throw Error('input');
  library=await PDFiumLibrary.init({wasmUrl:new URL('./pdfium-capped.wasm',import.meta.url).href});
  doc=await library.loadDocument(new Uint8Array(bytes));
  const pageCount=doc.getPageCount();if(!Number.isInteger(pageCount)||pageCount<1||pageCount>MAX_PAGES||pages.some(n=>n>pageCount))throw Error('pages');
  let usedLabels=0,usedChars=0;const result=[];
  for(const n of pages){
   if(usedLabels>=MAX_LABELS||usedChars>=MAX_CHARS){result.push({page:n,geometry:null,status:'deferred',labels:[]});continue;}
   try{
    page=doc.getPage(n-1);const geometry=pdfRasterGeometry(page),found=extractPdfLabels(page,geometry.width,geometry.height),labels=[];
    let truncated=false;
    for(const l of found.labels){if(usedLabels>=MAX_LABELS||usedChars+l.text.length>MAX_CHARS){truncated=true;break;}labels.push(l);usedLabels++;usedChars+=l.text.length;}
    result.push({page:n,geometry,status:truncated?'partial':found.status,labels});
   }catch{result.push({page:n,geometry:null,status:'unavailable',labels:[]});}
   finally{try{page?.close();}catch{}page=null;}
  }
  self.postMessage({pageCount,pages:result});
 }catch(e){self.postMessage({error:e instanceof Error&&e.message==='pages'?'Nieprawidłowy zakres stron PDF.':'Nie udało się bezpiecznie zindeksować tekstu PDF.'});}
 finally{try{page?.close();}catch{}try{doc?.destroy();}catch{}try{library?.destroy();}catch{}}
};
