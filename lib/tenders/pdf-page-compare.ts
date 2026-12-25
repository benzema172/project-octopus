import {validateOcrImage} from './local-ocr';

export type PdfGeometry={originalWidth:number;originalHeight:number;width:number;height:number};
export type PdfPreview={image:ArrayBuffer;pageCount:number;geometry:PdfGeometry};
export const COMPARE_MAX_PIXELS=1_000_000;
export function validatePdfPreview(data:unknown,page:number):PdfPreview{
 if(!data||typeof data!=='object')throw Error('Brak podglądu PDF.');
 const d=data as Partial<PdfPreview>&{error?:string};
 if(typeof d.error==='string')throw Error(d.error);
 if(!(d.image instanceof ArrayBuffer)||!Number.isInteger(d.pageCount)||d.pageCount!<page||d.pageCount!>200||!d.geometry)throw Error('Brak poprawnej geometrii podglądu PDF. Odśwież aplikację.');
 const {width,height}=validateOcrImage(d.image);
 const g=d.geometry;
 if(g.width!==width||g.height!==height||![g.originalWidth,g.originalHeight].every(v=>Number.isFinite(v)&&v>=1&&v<=20000))throw Error('Niezgodna geometria obrazu PDF.');
 // Pixel dimensions round down from a single scale; reject unrelated rasters.
 const aspectError=Math.abs(g.width*g.originalHeight-g.height*g.originalWidth);
 if(aspectError>g.originalWidth+g.originalHeight)throw Error('Niezgodne proporcje obrazu PDF.');
 return {image:d.image,pageCount:d.pageCount!,geometry:g};
}
export function scaleDenominator(value:string):number|null{
 return /^\d{1,5}$/.test(value)&&Number(value)>=1&&Number(value)<=99999?Number(value):null;
}
export function compareEligibility(a:PdfGeometry,b:PdfGeometry,scaleA:string,scaleB:string,aligned:boolean):string|null{
 if(Math.abs(a.originalWidth-b.originalWidth)>0.01||Math.abs(a.originalHeight-b.originalHeight)>0.01||a.width!==b.width||a.height!==b.height)
  return 'Różne rozmiary stron lub rastra. Nie nakładamy ich automatycznie.';
 const sa=scaleDenominator(scaleA),sb=scaleDenominator(scaleB);
 if(sa===null||sb===null)return 'Podaj obie skale odczytane z rysunków, nie wyliczamy ich z PDF.';
 if(sa!==sb)return 'Rysunki mają różne deklarowane skale. Porównuj je obok siebie.';
 if(!aligned)return 'Potwierdź zgodny widok, orientację i położenie tych samych punktów na obu stronach.';
 return null;
}
export function comparisonSize(width:number,height:number){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>4_000_000)throw Error('Niedozwolony rozmiar rastra.');
 const k=Math.min(1,Math.sqrt(COMPARE_MAX_PIXELS/(width*height)));
 return {width:Math.max(1,Math.floor(width*k)),height:Math.max(1,Math.floor(height*k))};
}
export function heatmap(a:Uint8ClampedArray,b:Uint8ClampedArray,threshold:number){
 if(a.length!==b.length||a.length%4!==0||a.length===0||a.length/4>COMPARE_MAX_PIXELS||!Number.isInteger(threshold)||threshold<20||threshold>150)throw Error('Niedozwolona macierz porównania.');
 const pixels=new Uint8ClampedArray(a.length);let changed=0;
 for(let i=0;i<a.length;i+=4){
  const delta=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
  if(delta>=threshold){changed++;pixels[i]=219;pixels[i+1]=39;pixels[i+2]=119;pixels[i+3]=255;}
  else{const gray=Math.round((a[i]+a[i+1]+a[i+2]+b[i]+b[i+1]+b[i+2])/6);const pale=Math.round(200+gray*55/255);pixels[i]=pixels[i+1]=pixels[i+2]=pale;pixels[i+3]=255;}
 }
 return {pixels,changed,total:a.length/4};
}
