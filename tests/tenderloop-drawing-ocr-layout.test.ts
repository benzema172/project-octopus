import {describe,it,expect} from 'vitest';
import {buildOcrDrawingLabels,mapOcrBox,rotatedDimensions,drawingLabelCitation,drawingLabelKey,validDrawingOcrProvenance,OCR_ENGINE} from '../lib/tenders/drawing-ocr-layout';
import {validateDrawingLabels,type DrawingCostRow,type DrawingEstimateIndex} from '../lib/tenders/drawing-estimate-links';
import {drawingLinkSource,linkRow,reviewProjectLink,projectLinkIdentity,readReviewedProjectLink,readProjectLinkEvents,PROJECT_LINK_KIND,savedOcrLabels,overlappingExtraction,exactDrawingSource} from '../lib/tenders/reviewed-project-links';
const g={width:1000,height:500,originalWidth:500,originalHeight:250};
const l={text:'Płytki podłogowe',line:1,confidence:92,bbox:{x0:100,y0:150,x1:250,y1:180}};
const row:DrawingCostRow={id:'r',label:'Płytki podłogowe',reference:'D1',documentRevision:null,unit:'m2',quantity:28,origin:'boq',variants:['boq','full'],unitCost:90,lineCost:2520};
const idx:DrawingEstimateIndex={revision:3,valid:true,rows:[row]};
const page={name:'skan.pdf',sha256:'a'.repeat(64),page:1,total:2,geometry:g};
const key='[]',digest='b'.repeat(64);
describe('local scanned drawing OCR geometry and reviewed source',()=>{
 it('maps all four orientations back to original raster with exact rectangle',()=>{
  const expectBox={x:100,y:150,w:150,h:30};
  expect(mapOcrBox(l.bbox,g,0)).toEqual(expectBox);
  expect(rotatedDimensions(g,90)).toEqual({width:500,height:1000});
  expect(mapOcrBox({x0:320,y0:100,x1:350,y1:250},g,90)).toEqual(expectBox);
  expect(mapOcrBox({x0:750,y0:320,x1:900,y1:350},g,180)).toEqual(expectBox);
  expect(mapOcrBox({x0:150,y0:750,x1:180,y1:900},g,270)).toEqual(expectBox);
  expect(mapOcrBox({x0:0,y0:0,x1:501,y1:30},g,90)).toBeNull();
 });
 it('bounds OCR transcript, identifies confidence and OCR offsets distinct from PDF',()=>{
  const a=buildOcrDrawingLabels({status:'ready',lines:[l,{...l,line:2,text:'Panele',confidence:45}]},g,0);
  expect(a.status).toBe('ready');expect(a.labels[0]).toMatchObject({text:l.text,start:0,end:l.text.length,ocr:{engine:OCR_ENGINE,line:1,confidence:92,rotation:0}});
  expect(a.labels[1].start).toBe(l.text.length+1);
  expect(drawingLabelCitation(a.labels[0])).toContain('transkrypcji OCR');
  expect(drawingLabelKey(a.labels[0])).not.toBe(drawingLabelKey({...a.labels[0],ocr:undefined}));
  expect(validateDrawingLabels(a,g).status).toBe('ready');
  expect(validDrawingOcrProvenance({...a.labels[0].ocr,rotation:45})).toBe(false);
  expect(buildOcrDrawingLabels({status:'empty',lines:[l]},g,0).status).toBe('unavailable');
  expect(buildOcrDrawingLabels({status:'ready',lines:[l,{...l,bbox:{x0:999,y0:0,x1:1001,y1:20},line:2}]},g,0)).toMatchObject({status:'partial',labels:[expect.objectContaining({text:l.text})]});
 });
 it('zero guessed metadata: no approval under 60 confidence, no disguised native source',()=>{
  const label=buildOcrDrawingLabels({status:'ready',lines:[l]},g,0).labels[0];
  const source=drawingLinkSource(page,label),proposal={revision:3,row:linkRow(row),source,documentKey:key,confirmed:true};
  expect(source.kind).toBe('pdf_ocr');
  const link=reviewProjectLink(proposal,idx,key,digest,[]);expect(link?.source).toEqual(source);
  expect(reviewProjectLink({...proposal,source:{...source,kind:'pdf_text'}},idx,key,digest,[])).toBeNull();
  expect(reviewProjectLink({...proposal,source:{...source,label:{...label,ocr:{...label.ocr,confidence:59}}}},idx,key,digest,[])).toBeNull();
  expect(reviewProjectLink({...proposal,source:{...source,label:{...label,ocr:{...label.ocr,rotation:45}}}},idx,key,digest,[])).toBeNull();
  expect(readReviewedProjectLink({...link,source:{...source,label:{...label,ocr:{...label.ocr,engine:'unknown'}}}})).toBeNull();
 });
 it('reopens reviewed OCR label without model rerun only when exact SHA, geometry, page and revision match',()=>{
  const label=buildOcrDrawingLabels({status:'ready',lines:[l]},g,0).labels[0],source=drawingLinkSource(page,label);
  const link=reviewProjectLink({revision:3,row:linkRow(row),source,documentKey:key,confirmed:true},idx,key,digest,[])!;
  const persisted=readProjectLinkEvents([{id:'10000000-0000-4000-8000-000000000001',kind:PROJECT_LINK_KIND,detail:{link,generation:1},created_at:'2026-12-25T18:00:00Z'}],idx,digest);
  const list={links:persisted.links,revision:3,documentKey:key,partial:false,invalid:0,writable:true};
  expect(savedOcrLabels(list,3,key,page)).toEqual([label]);
  expect(savedOcrLabels(list,3,key,{...page,sha256:'c'.repeat(64)})).toEqual([]);
  expect(savedOcrLabels(list,3,key,{...page,page:2})).toEqual([]);
  expect(savedOcrLabels(list,4,key,page)).toEqual([]);
  expect(savedOcrLabels(list,3,'changed',page)).toEqual([]);
  expect(exactDrawingSource(source,page,{...label,ocr:{...label.ocr!,rotation:90}})).toBe(false);
  const native=drawingLinkSource(page,{...label,ocr:undefined});
  const nativeLink=reviewProjectLink({revision:3,row:linkRow(row),source:{...native,label:Object.fromEntries(Object.entries(native.label).filter(([k])=>k!=='ocr'))},documentKey:key,confirmed:true},idx,key,digest,[])!;
  expect(projectLinkIdentity(link)).not.toBe(projectLinkIdentity(nativeLink));
  expect(overlappingExtraction(link,nativeLink)).toBe(true);
  expect(overlappingExtraction(link,{...nativeLink,source:{...native,label:{...native.label,x:500}}})).toBe(false);
 });
});
