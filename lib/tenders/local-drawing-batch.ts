import {LOCAL_OCR_PDF_MAX_BYTES,validateOcrPdf} from './local-ocr';
import {validateDrawingBatch,type DrawingBatch,DRAWING_BATCH_MAX_PAGES} from './drawing-batch-index';
export async function readLocalDrawingBatch(file:File,pages:number[],expected:{sha256:string;total:number},signal:AbortSignal):Promise<DrawingBatch>{
 if(file.size>LOCAL_OCR_PDF_MAX_BYTES||!pages.length||pages.length>DRAWING_BATCH_MAX_PAGES||new Set(pages).size!==pages.length||pages.some(n=>!Number.isInteger(n)||n<1||n>expected.total))throw Error('Wybierz poprawny zakres i PDF do 10 MiB.');
 const bytes=await file.arrayBuffer();validateOcrPdf(bytes,String(pages[0]));
 const digest=await crypto.subtle.digest('SHA-256',bytes),sha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
 if(signal.aborted)throw Error('Anulowano.');
 if(sha256!==expected.sha256)throw Error('Wybrany plik nie odpowiada otwartemu rysunkowi (inny SHA-256). Najpierw otwórz właściwy PDF.');
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error('Anulowano.'));return;}
  const worker=new Worker('/tender-ocr-v7/pdf-index-labels.mjs',{type:'module'});
  const release=()=>{clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',cancel);};
  const cancel=()=>{release();reject(Error('Anulowano indeks.'));};
  const timer=setTimeout(()=>{release();reject(Error('Przekroczono limit 60 s. Wybierz mniej stron.'));},60_000);
  signal.addEventListener('abort',cancel,{once:true});
  worker.onerror=()=>{release();reject(Error('Nie udało się uruchomić lokalnego indeksowania.'));};
  worker.onmessage=({data})=>{release();try{resolve({name:file.name,sha256,total:expected.total,pages:validateDrawingBatch(data,pages,expected.total)});}catch(e){reject(e);}};
  try{worker.postMessage({bytes,pages},[bytes]);}catch(e){release();reject(e);}
 });
}
