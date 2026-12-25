import {validateDrawingLabels,type DrawingLabel,type DrawingLabels} from './drawing-estimate-links';
import type {PdfGeometry} from './pdf-page-compare';
export const DRAWING_BATCH_MAX_PAGES=24,DRAWING_BATCH_MAX_LABELS=2400,DRAWING_BATCH_MAX_CHARS=100000;
export const DRAWING_CACHE_MAX_PAGES=64,DRAWING_CACHE_MAX_LABELS=6000,DRAWING_CACHE_MAX_CHARS=250000;
export type IndexedDrawingPage={page:number;geometry:PdfGeometry|null;status:DrawingLabels['status']|'deferred';labels:DrawingLabel[]};
export type DrawingBatch={name:string;sha256:string;total:number;pages:IndexedDrawingPage[]};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const int=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=min&&x<=max;
export function validIndexGeometry(x:unknown):x is PdfGeometry{
 if(!object(x)||!int(x.width,1,4096)||!int(x.height,1,4096)||x.width*x.height>4_000_000||
  typeof x.originalWidth!=='number'||typeof x.originalHeight!=='number'||![x.originalWidth,x.originalHeight].every(v=>Number.isFinite(v)&&v>=1&&v<=20000))return false;
 return Math.abs(x.width*x.originalHeight-x.height*x.originalWidth)<=x.originalWidth+x.originalHeight;
}
export function batchPages(from:string,to:string,total:number):number[]{
 if(!/^\d{1,3}$/.test(from)||!/^\d{1,3}$/.test(to)||!int(total,1,200))throw Error('Podaj numery stron.');
 const a=Number(from),b=Number(to);
 if(a<1||b<a||b>total||b-a+1>DRAWING_BATCH_MAX_PAGES)throw Error('Wybierz maksymalnie 24 strony w zakresie dokumentu.');
 return Array.from({length:b-a+1},(_,i)=>a+i);
}
export function validateDrawingBatch(raw:unknown,expectedPages:number[],expectedTotal:number):IndexedDrawingPage[]{
 if(!object(raw))throw Error('Brak wyniku indeksu.');
 if(typeof raw.error==='string')throw Error(raw.error);
 if(!int(raw.pageCount,1,200)||raw.pageCount!==expectedTotal||!Array.isArray(raw.pages)||raw.pages.length!==expectedPages.length||
  !expectedPages.length||expectedPages.length>DRAWING_BATCH_MAX_PAGES||new Set(expectedPages).size!==expectedPages.length||expectedPages.some(p=>!int(p,1,expectedTotal)))throw Error('Niezgodny zestaw indeksowanych stron.');
 let labels=0,chars=0;
 const result:IndexedDrawingPage[]=[];
 for(let i=0;i<raw.pages.length;i++){
  const p=raw.pages[i];
  if(!object(p)||p.page!==expectedPages[i]||!Array.isArray(p.labels))throw Error('Niezgodna strona indeksu.');
  if(p.status==='deferred'||p.status==='unavailable'&&p.geometry===null){
   if(p.geometry!==null||p.labels.length)throw Error('Nieprawidłowa nieodczytana strona.');
   result.push({page:p.page as number,geometry:null,status:p.status as 'deferred'|'unavailable',labels:[]});continue;
  }
  if(!validIndexGeometry(p.geometry)||!['ready','partial','empty','unavailable'].includes(String(p.status))||p.labels.some(l=>object(l)&&l.ocr!==undefined))throw Error('Niezgodne źródło lub geometria indeksu.');
  const checked=validateDrawingLabels({status:p.status,labels:p.labels},p.geometry);
  if(checked.status!==p.status||checked.labels.length!==p.labels.length)throw Error('Niezgodne oznaczenia indeksu.');
  labels+=checked.labels.length;chars+=checked.labels.reduce((n,l)=>n+l.text.length,0);
  if(labels>DRAWING_BATCH_MAX_LABELS||chars>DRAWING_BATCH_MAX_CHARS)throw Error('Przekroczono limit indeksu.');
  result.push({page:p.page as number,geometry:p.geometry,status:checked.status,labels:checked.labels});
 }
 return result;
}
export function mergeDrawingBatch(old:DrawingBatch|null,batch:DrawingBatch):DrawingBatch|null{
 const same=old?.sha256===batch.sha256&&old.total===batch.total;
 const byPage=new Map((same?old.pages:[]).map(p=>[p.page,p]));
 for(const p of batch.pages){
  const prior=byPage.get(p.page);
  if(prior&&(prior.status==='ready'||prior.status==='empty'||prior.status==='partial')&&(p.status==='deferred'||p.status==='unavailable'||p.status==='partial'&&p.labels.length<prior.labels.length))continue;
  byPage.set(p.page,p);
 }
 const pages=[...byPage.values()].sort((a,b)=>a.page-b.page);
 if(pages.length>DRAWING_CACHE_MAX_PAGES||pages.reduce((n,p)=>n+p.labels.length,0)>DRAWING_CACHE_MAX_LABELS||pages.reduce((n,p)=>n+p.labels.reduce((m,l)=>m+l.text.length,0),0)>DRAWING_CACHE_MAX_CHARS)return null;
 return {...batch,pages};
}
export function unreadBatchPages(old:DrawingBatch|null,sha256:string,requested:number[]){
 const done=new Set(old?.sha256===sha256?old.pages.filter(p=>p.status==='ready'||p.status==='empty').map(p=>p.page):[]);
 return requested.filter(p=>!done.has(p));
}
export const DRAWING_CACHE_MAX_FILES=8;
/** Keep metadata of multiple local files in the case session; no original bytes stored here. */
export function mergeDrawingLibrary(previous:readonly DrawingBatch[],batch:DrawingBatch):DrawingBatch[]|null{
 const prior=previous.find(p=>p.sha256===batch.sha256)??null,merged=mergeDrawingBatch(prior,batch);
 if(!merged)return null;
 const library=[...previous.filter(p=>p.sha256!==batch.sha256),merged];
 const pages=library.flatMap(p=>p.pages);
 if(library.length>DRAWING_CACHE_MAX_FILES||pages.length>DRAWING_CACHE_MAX_PAGES||pages.reduce((n,p)=>n+p.labels.length,0)>DRAWING_CACHE_MAX_LABELS||pages.reduce((n,p)=>n+p.labels.reduce((m,l)=>m+l.text.length,0),0)>DRAWING_CACHE_MAX_CHARS)return null;
 return library;
}
