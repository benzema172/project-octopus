import type {PdfGeometry} from './pdf-page-compare';
import type {DrawingLabel,DrawingLabels,DrawingOcrProvenance} from './drawing-estimate-links';
export type OcrRotation=0|90|180|270;
export const OCR_ENGINE='tesseract.js-7.0.0' as const;
export const OCR_MIN_REVIEW_CONFIDENCE=60;
export const OCR_LINE_LIMIT=600,OCR_TRANSCRIPT_LIMIT=12000;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const validOcrRotation=(x:unknown):x is OcrRotation=>x===0||x===90||x===180||x===270;
export const rotatedDimensions=(geometry:Pick<PdfGeometry,'width'|'height'>,rotation:OcrRotation)=>rotation===90||rotation===270?{width:geometry.height,height:geometry.width}:{width:geometry.width,height:geometry.height};
export function validDrawingOcrProvenance(x:unknown):x is DrawingOcrProvenance{
 return object(x)&&Object.keys(x).length===4&&x.engine===OCR_ENGINE&&typeof x.line==='number'&&Number.isSafeInteger(x.line)&&x.line>=1&&x.line<=2400&&typeof x.confidence==='number'&&Number.isFinite(x.confidence)&&x.confidence>=0&&x.confidence<=100&&validOcrRotation(x.rotation);
}
export function mapOcrBox(box:{x0:number;y0:number;x1:number;y1:number},geometry:Pick<PdfGeometry,'width'|'height'>,rotation:OcrRotation){
 const {width:W,height:H}=geometry,{width,height}=rotatedDimensions(geometry,rotation);
 const {x0,y0,x1,y1}=box;
 if(!validOcrRotation(rotation)||![W,H,x0,y0,x1,y1].every(Number.isFinite)||W<1||H<1||x0<0||y0<0||x1<=x0||y1<=y0||x1>width||y1>height)return null;
 if(rotation===90)return {x:y0,y:H-x1,w:y1-y0,h:x1-x0};
 if(rotation===180)return {x:W-x1,y:H-y1,w:x1-x0,h:y1-y0};
 if(rotation===270)return {x:W-y1,y:x0,w:y1-y0,h:x1-x0};
 return {x:x0,y:y0,w:x1-x0,h:y1-y0};
}
/** OCR 'start/end' refer to the bounded *reconstructed OCR-line transcript*,
 * never to PDFium or native PDF text offsets. Word/line confidence isn't proof of correctness. */
export function buildOcrDrawingLabels(raw:unknown,geometry:PdfGeometry,rotation:OcrRotation):DrawingLabels{
 if(!object(raw)||!['ready','partial','empty','unavailable'].includes(String(raw.status))||!Array.isArray(raw.lines)||raw.lines.length>OCR_LINE_LIMIT||!validOcrRotation(rotation))return {status:'unavailable',labels:[]};
 if(raw.status==='unavailable'||raw.status==='empty')return raw.lines.length?{status:'unavailable',labels:[]}:{status:raw.status,labels:[]};
 let offset=0,prior=0,partial=raw.status==='partial';const labels:DrawingLabel[]=[];
 for(const a of raw.lines){
  if(!object(a)||typeof a.text!=='string'||a.text.length<2||a.text.length>200||a.text!==a.text.trim()||/[\r\n\x00-\x1f]/u.test(a.text)||
   typeof a.line!=='number'||!Number.isSafeInteger(a.line)||a.line<=prior||a.line>2400||typeof a.confidence!=='number'||!Number.isFinite(a.confidence)||a.confidence<0||a.confidence>100||
   !object(a.bbox)||![a.bbox.x0,a.bbox.y0,a.bbox.x1,a.bbox.y1].every(x=>typeof x==='number'&&Number.isFinite(x))){partial=true;continue;}
  prior=a.line;
  if(offset+a.text.length>OCR_TRANSCRIPT_LIMIT){partial=true;break;}
  const box=mapOcrBox(a.bbox as {x0:number;y0:number;x1:number;y1:number},geometry,rotation);
  if(!box){partial=true;continue;}
  labels.push({text:a.text,start:offset,end:offset+a.text.length,...box,ocr:{engine:OCR_ENGINE,line:a.line,confidence:a.confidence,rotation}});
  offset+=a.text.length+1;
 }
 return {status:partial?'partial':labels.length?'ready':'empty',labels};
}
export function drawingLabelKey(label:DrawingLabel){
 return JSON.stringify([label.ocr?.engine??'pdf_text',label.ocr?.rotation??0,label.ocr?.line??null,label.start,label.end,label.text,label.x,label.y,label.w,label.h]);
}
export function drawingLabelCitation(label:DrawingLabel){
 return label.ocr?'OCR · linia '+label.ocr.line+' · '+Math.round(label.ocr.confidence)+'% pewność odczytu silnika · obrót '+label.ocr.rotation+'° · znaki transkrypcji OCR '+label.start+'–'+label.end:'Tekst PDF · znaki '+label.start+'–'+label.end;
}
