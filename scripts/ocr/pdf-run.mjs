// A disposable dedicated worker; no PDF URLs, document viewer, script engine, form initialization or network uploads.
import { PDFiumLibrary } from './pdfium-browser.mjs';
import { extractPdfLabels } from './pdf-labels.mjs';
const MAX_INPUT=10*1024*1024,MAX_PAGES=200,MAX_PIXELS=4_000_000,MAX_IMAGE=2*1024*1024;
let started=false;
self.onmessage=async({data})=>{
 if(started)return;
 started=true;
 let library,doc,page,canvas,ocrWorker;
 try{
  const {bytes,pageNumber,previewOnly,scopePages,includeLabels}=data??{};
  const scope=scopePages!==undefined;
  if(scope&&(!Array.isArray(scopePages)||scopePages.length<1||scopePages.length>5||new Set(scopePages).size!==scopePages.length||scopePages.some(n=>!Number.isInteger(n)||n<1||n>MAX_PAGES)))throw Error("input");
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<8||bytes.byteLength>MAX_INPUT||(!scope&&(!Number.isInteger(pageNumber)||pageNumber<1||pageNumber>MAX_PAGES)))throw Error('input');
  const prefix=new Uint8Array(bytes,0,5);
  if(prefix.some((x,i)=>x!==[37,80,68,70,45][i]))throw Error('input');
  const wasmUrl=new URL('./pdfium-capped.wasm',import.meta.url);
  library=await PDFiumLibrary.init({wasmUrl:wasmUrl.href});
  doc=await library.loadDocument(new Uint8Array(bytes));
  const pageCount=doc.getPageCount();
  if(!Number.isInteger(pageCount)||pageCount<1||pageCount>MAX_PAGES)throw Error('pages');
  if(scope){
   if(scopePages.some(n=>n>pageCount))throw Error('page');
   const pages=[];
   for(const n of scopePages){page=doc.getPage(n-1);const text=page.getText();pages.push({page:n,text:text.slice(0,4000),truncated:text.length>4000});page.close();page=null;}
   self.postMessage({pages,pageCount});return;
  }
  if(pageNumber>pageCount)throw Error('page');
  page=doc.getPage(pageNumber-1);
  const {originalWidth:w,originalHeight:h}=page.getOriginalSize();
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w>20000||h>20000)throw Error('geometry');
  const scale=Math.min(3,4096/w,4096/h,Math.sqrt(MAX_PIXELS/(w*h)));
  const width=Math.floor(w*scale),height=Math.floor(h*scale);
  if(width<1||height<1||width*height>MAX_PIXELS||width>4096||height>4096)throw Error('geometry');
  const raw=await page.render({width,height,scale:1,renderFormFields:false,transparent:false,colorSpace:'RGBA'});
  if(raw.width!==width||raw.height!==height||raw.data.byteLength!==width*height*4)throw Error('geometry');
  canvas=new OffscreenCanvas(width,height);
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw Error('canvas');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(raw.data),width,height),0,0);
  let encoded=await canvas.convertToBlob({type:'image/jpeg',quality:0.88});
  if(encoded.size>MAX_IMAGE)encoded=await canvas.convertToBlob({type:'image/jpeg',quality:0.72});
  if(encoded.size>MAX_IMAGE||encoded.size<=0)throw Error('image');
  const image=await encoded.arrayBuffer();
  const labels=previewOnly===true&&includeLabels===true?extractPdfLabels(page,width,height):undefined;
  // Destroy PDF state before loading OCR to reduce overlapping working sets.
  page.close();page=null;doc.destroy();doc=null;library.destroy();library=null;canvas.width=1;canvas.height=1;
  if(previewOnly===true){self.postMessage({image,pageCount,geometry:{originalWidth:w,originalHeight:h,width,height},...(labels?{drawingLabels:labels}:{})},[image]);return;}
  ocrWorker=new Worker(new URL('./run.js',import.meta.url));
  const result=await new Promise((resolve,reject)=>{
   ocrWorker.onerror=()=>reject(Error('ocr'));
   ocrWorker.onmessage=({data})=>typeof data?.text==='string'?resolve(data):reject(Error('ocr'));
   ocrWorker.postMessage({bytes:image},[image]);
  });
  self.postMessage({...result,pageCount});
 }catch(error){
  const code=error instanceof Error?error.message:'';
  const errorMessages={input:'Nieprawidłowy PDF lub numer strony. Maks. 10 MB.',pages:'PDF musi mieć od 1 do 200 stron.',page:'Podana strona nie istnieje w dokumencie.',geometry:'Niedozwolony rozmiar strony PDF.',image:'Obraz strony przekracza limit 2 MB. Użyj ręcznego wycinka.',canvas:'Przeglądarka nie obsługuje lokalnego renderowania PDF.',ocr:'Nie udało się odczytać obrazu strony.'};
  self.postMessage({error:Object.hasOwn(errorMessages,code)?errorMessages[code]:'Nie udało się bezpiecznie otworzyć PDF (szyfrowanie, uszkodzenie lub limit zasobów). Użyj obrazu strony.'});
 }finally{
  ocrWorker?.terminate();
  try{page?.close();}catch{}try{doc?.destroy();}catch{}try{library?.destroy();}catch{}
  if(canvas){canvas.width=1;canvas.height=1;}
 }
};
