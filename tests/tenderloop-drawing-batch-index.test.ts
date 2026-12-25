import {describe,it,expect} from 'vitest';
import {batchPages,validateDrawingBatch,mergeDrawingBatch,mergeDrawingLibrary,unreadBatchPages,DRAWING_CACHE_MAX_PAGES,DRAWING_CACHE_MAX_FILES,type DrawingBatch,type IndexedDrawingPage} from '../lib/tenders/drawing-batch-index';
const g={width:1000,height:500,originalWidth:500,originalHeight:250};
const label={text:'Płytki podłogowe',start:0,end:16,x:10,y:15,w:100,h:20};
const page=(n:number,status:IndexedDrawingPage['status']='ready'):IndexedDrawingPage=>({page:n,geometry:status==='deferred'?null:g,status,labels:status==='ready'||status==='partial'?[label]:[]});
const batch=(pages:IndexedDrawingPage[],sha='a'.repeat(64),total=100):DrawingBatch=>({name:'Rzut.pdf',sha256:sha,total,pages});
describe('bounded local native multi-page drawing index',()=>{
 it('validates explicit range up to 24 pages and actual document count',()=>{
  expect(batchPages('1','24',200)).toEqual(Array.from({length:24},(_,i)=>i+1));
  expect(batchPages('197','200',200)).toEqual([197,198,199,200]);
  for(const [a,b,t] of [['1','25',200],['0','1',200],['2','1',10],['1','11',10],['1e2','101',200],['1','2',201]] as const)expect(()=>batchPages(a,b,t)).toThrow();
 });
 it('requires exact requested pages and total, not a purported complete scan',()=>{
  const ready=page(1),empty=page(2,'empty'),deferred=page(3,'deferred');
  expect(validateDrawingBatch({pageCount:5,pages:[ready,empty,deferred]},[1,2,3],5)).toEqual([ready,empty,deferred]);
  for(const raw of [{pageCount:4,pages:[ready,empty,deferred]},{pageCount:5,pages:[empty,ready,deferred]},{pageCount:5,pages:[ready,empty]},{pageCount:5,pages:[ready,empty,{...deferred,labels:[label]}]},{pageCount:5,pages:[{...ready,geometry:{...g,width:500}},empty,deferred]},{pageCount:5,pages:[{...ready,labels:[{...label,ocr:{engine:'tesseract.js-7.0.0',confidence:90,line:1,rotation:0}}]},empty,deferred]}])expect(()=>validateDrawingBatch(raw,[1,2,3],5)).toThrow();
 });
 it('preserves older complete or better partial page when a retry is deferred or unavailable',()=>{
  const p=page(1),partial={...page(2,'partial'),labels:[label,{...label,start:20,end:36}]},old=batch([p,partial]);
  const next=mergeDrawingBatch(old,batch([page(1,'deferred'),page(2,'partial'),page(3,'empty')]));
  expect(next?.pages).toEqual([p,partial,page(3,'empty')]);
  expect(unreadBatchPages(next,'a'.repeat(64),[1,2,3,4])).toEqual([2,4]);
  expect(unreadBatchPages(next,'b'.repeat(64),[1,2,3,4])).toEqual([1,2,3,4]);
 });
 it('never applies metadata across a different SHA/total, caches different files independently',()=>{
  const p=batch([page(1)],'a'.repeat(64)),q=batch([page(2)],'b'.repeat(64));
  expect(mergeDrawingBatch(p,q)?.pages).toEqual(q.pages);
  const library=mergeDrawingLibrary([p],q);expect(library?.map(x=>x.sha256)).toEqual([p.sha256,q.sha256]);
  const next=mergeDrawingLibrary(library!,batch([page(3)],p.sha256));expect(next?.find(x=>x.sha256===p.sha256)?.pages.map(x=>x.page)).toEqual([1,3]);
  expect(next?.find(x=>x.sha256===q.sha256)?.pages.map(x=>x.page)).toEqual([2]);
 });
 it('refuses cache overflow without evicting an existing index silently',()=>{
  const full=batch(Array.from({length:DRAWING_CACHE_MAX_PAGES},(_,i)=>page(i+1)));
  expect(mergeDrawingBatch(full,batch([page(DRAWING_CACHE_MAX_PAGES+1)]))).toBeNull();
  expect(mergeDrawingLibrary([full],batch([page(1)],'b'.repeat(64)))).toBeNull();
  const files=Array.from({length:DRAWING_CACHE_MAX_FILES},(_,i)=>batch([page(1)],String(i).repeat(64)));
  expect(mergeDrawingLibrary(files,batch([page(1)],'9'.repeat(64)))).toBeNull();
 });
});
