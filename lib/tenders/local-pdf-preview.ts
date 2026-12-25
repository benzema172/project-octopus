import {validateOcrPdf,LOCAL_OCR_PDF_MAX_BYTES} from './local-ocr';
import {validatePdfPreview,type PdfGeometry,type PdfPreview} from './pdf-page-compare';
import {validateDrawingLabels,type DrawingLabels} from './drawing-estimate-links';
export type LocalPdfPage={name:string;page:number;total:number;sha256:string;geometry:PdfGeometry;blob:Blob;drawingLabels?:DrawingLabels};
function renderPage(bytes:ArrayBuffer,page:number,signal:AbortSignal,includeLabels:boolean):Promise<PdfPreview&{drawingLabels?:DrawingLabels}>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error('Anulowano.'));return;}
  const worker=new Worker('/tender-ocr-v7/pdf-run.mjs?geometry=3',{type:'module'});
  const finish=()=>{clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',cancel);};
  const cancel=()=>{finish();reject(Error('Anulowano.'));};
  const timer=setTimeout(()=>{finish();reject(Error('Przekroczono limit 60 s na stronę.'));},60_000);
  signal.addEventListener('abort',cancel,{once:true});
  worker.onerror=()=>{finish();reject(Error('Nie udało się otworzyć strony PDF.'));};
  worker.onmessage=({data})=>{finish();try{const p=validatePdfPreview(data,page);resolve({...p,...(includeLabels?{drawingLabels:validateDrawingLabels(data?.drawingLabels,p.geometry)}:{})});}catch(e){reject(e);}};
  try{worker.postMessage({bytes,pageNumber:page,previewOnly:true,includeLabels},[bytes]);}catch(e){finish();reject(e);}
 });
}
export async function readLocalPdfPage(file:File,pageText:string,signal:AbortSignal,includeLabels=false):Promise<LocalPdfPage>{
 if(file.size>LOCAL_OCR_PDF_MAX_BYTES)throw Error('Maksymalnie 10 MiB na dokument.');
 const bytes=await file.arrayBuffer(),page=validateOcrPdf(bytes,pageText);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 if(signal.aborted)throw Error('Anulowano.');
 const {image,pageCount,geometry,drawingLabels}=await renderPage(bytes,page,signal,includeLabels);
 return {name:file.name,page,total:pageCount,geometry,sha256:Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join(''),blob:new Blob([image],{type:'image/jpeg'}),drawingLabels};
}
