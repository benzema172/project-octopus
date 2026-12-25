import {validateOcrImage,LOCAL_OCR_MAX_BYTES} from './local-ocr';
import {buildOcrDrawingLabels,rotatedDimensions,validOcrRotation,type OcrRotation} from './drawing-ocr-layout';
import type {DrawingLabels} from './drawing-estimate-links';
import type {PdfGeometry} from './pdf-page-compare';
async function rotateRaster(blob:Blob,geometry:PdfGeometry,rotation:OcrRotation,signal:AbortSignal){
 let bytes=await blob.arrayBuffer();
 const dimensions=validateOcrImage(bytes);
 if(dimensions.width!==geometry.width||dimensions.height!==geometry.height)throw Error('Niezgodny raster rysunku.');
 if(signal.aborted)throw Error('Anulowano.');
 if(rotation===0)return bytes;
 const img=await createImageBitmap(blob),rotated=rotatedDimensions(geometry,rotation);
 const canvas=new OffscreenCanvas(rotated.width,rotated.height);
 try{
  if(img.width!==geometry.width||img.height!==geometry.height||signal.aborted)throw Error('Niezgodny raster lub anulowano.');
  const c=canvas.getContext('2d',{alpha:false});if(!c)throw Error('Brak lokalnego obracania obrazu.');
  c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);
  if(rotation===90){c.translate(canvas.width,0);c.rotate(Math.PI/2);}
  else if(rotation===180){c.translate(canvas.width,canvas.height);c.rotate(Math.PI);}
  else {c.translate(0,canvas.height);c.rotate(-Math.PI/2);}
  c.drawImage(img,0,0);
  let b=await canvas.convertToBlob({type:'image/jpeg',quality:.9});
  if(b.size>LOCAL_OCR_MAX_BYTES)b=await canvas.convertToBlob({type:'image/jpeg',quality:.72});
  if(b.size>LOCAL_OCR_MAX_BYTES||signal.aborted)throw Error('Obrócony raster za duży lub anulowano.');
  bytes=await b.arrayBuffer();
  const actual=validateOcrImage(bytes);if(actual.width!==rotated.width||actual.height!==rotated.height)throw Error('Niezgodny obrócony raster.');
  return bytes;
 }finally{img.close();canvas.width=1;canvas.height=1;}
}
export async function readLocalDrawingOcr(blob:Blob,geometry:PdfGeometry,rotation:OcrRotation,signal:AbortSignal):Promise<DrawingLabels>{
 if(!validOcrRotation(rotation)||blob.size<1||blob.size>LOCAL_OCR_MAX_BYTES)throw Error('Nieprawidłowy raster OCR.');
 const bytes=await rotateRaster(blob,geometry,rotation,signal);
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error('Anulowano.'));return;}
  const worker=new Worker('/tender-ocr-v7/run.js?layout=1');
  const release=()=>{clearTimeout(timer);worker.terminate();signal.removeEventListener('abort',cancel);};
  const cancel=()=>{release();reject(Error('Anulowano OCR.'));};
  const timer=setTimeout(()=>{release();reject(Error('Przekroczono lokalny limit 60 s OCR.'));},60_000);
  signal.addEventListener('abort',cancel,{once:true});
  worker.onerror=()=>{release();reject(Error('Nie udało się uruchomić OCR.'));};
  worker.onmessage=({data})=>{release();if(typeof data?.error==='string'){reject(Error(data.error));return;}resolve(buildOcrDrawingLabels(data?.layout,geometry,rotation));};
  try{worker.postMessage({bytes,layout:true},[bytes]);}catch(e){release();reject(e);}
 });
}
