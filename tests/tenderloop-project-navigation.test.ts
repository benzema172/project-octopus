import {describe,it,expect} from 'vitest';
import {makeCrossRowNavigation,navAtRevision,navMatchesEstimate,cachedCandidateDrawingPage} from '../lib/tenders/project-navigation';
import {drawingLinkSource,excerptLinkSource} from '../lib/tenders/reviewed-project-links';
import type {DrawingCostRow,DrawingEstimateIndex,DrawingPageEvidence,DrawingMatch} from '../lib/tenders/drawing-estimate-links';
const row:DrawingCostRow={id:'r1',label:'Płytki podłogowe',reference:'KNR 1',documentRevision:'v2',unit:'m2',quantity:25,origin:'boq',variants:['full','boq'],unitCost:90,lineCost:2250};
const idx:DrawingEstimateIndex={revision:3,valid:true,rows:[row]},key='[["doc",2,"2026-12-25T18:00:00Z"]]';
const label={text:'Płytki podłogowe',start:0,end:16,x:100,y:100,w:75,h:20};
const match:DrawingMatch={row,kind:'material_context',why:'Candidate'};
const page:DrawingPageEvidence={name:'Rzut.pdf',sha256:'a'.repeat(64),page:2,total:5,geometry:{originalWidth:500,originalHeight:250,width:1000,height:500},revision:3,documentKey:key,blob:new Blob(),labels:[{label,matches:[match]}]};
const source=drawingLinkSource(page,label);
describe('exact cross navigation',()=>{
 it('keeps candidate explicit, pins row fingerprint and blocks revision or changed quantity/unit/variant',()=>{
  const nav=makeCrossRowNavigation(row,3,key,source,'candidate')!;
  expect(nav.proof).toBe('candidate');expect(nav.source).toEqual(source);expect(nav.row).not.toHaveProperty('unitCost');
  expect(navAtRevision(nav,3,key)).toBe(true);
  expect(navMatchesEstimate(nav,idx,key)).toBe(true);
  expect(navMatchesEstimate(nav,{...idx,revision:4},key)).toBe(false);
  expect(navMatchesEstimate(nav,idx,'[]')).toBe(false);
  expect(navMatchesEstimate(nav,{...idx,valid:false},key)).toBe(false);
  for(const changed of [{...row,quantity:26},{...row,unit:'m'},{...row,variants:['full']},{...row,documentRevision:'v3'},{...row,id:'other'}])expect(navMatchesEstimate(nav,{...idx,rows:[changed]},key)).toBe(false);
 });
 it('never restores a stale or unrelated local candidate raster',()=>{
  const nav=makeCrossRowNavigation(row,3,key,source,'candidate')!;
  expect(cachedCandidateDrawingPage(nav,3,key,source,[page])).toBe(page);
  for(const changed of [{...page,revision:2},{...page,page:3},{...page,sha256:'b'.repeat(64)},{...page,documentKey:'[]'},{...page,labels:[{label:{...label,x:101},matches:[match]}]},{...page,labels:[{label,matches:[{...match,row:{...row,quantity:26}}]}]}])expect(cachedCandidateDrawingPage(nav,3,key,source,[changed])).toBeUndefined();
  expect(cachedCandidateDrawingPage({...nav,proof:'reviewed'},3,key,source,[page])).toBeUndefined();
  expect(cachedCandidateDrawingPage(nav,3,key,{...source,page:3},[page])).toBeUndefined();
 });
 it('allows an exact saved excerpt or row only, rejects corrupt geometry and unknown document versions',()=>{
  const excerpt=excerptLinkSource({id:'1',documentId:'00000000-0000-4000-8000-000000000001',title:'Projekt.pdf',version:2,sourceUrl:null,quote:'Posadzka z płytek gresowych.',offset:20,pageLabel:2});
  expect(makeCrossRowNavigation(row,3,key,excerpt,'reviewed')?.source).toEqual(excerpt);
  expect(makeCrossRowNavigation(row,3,key,undefined,'candidate')?.source).toBeUndefined();
  expect(makeCrossRowNavigation(row,0,key,source,'candidate')).toBeNull();
  expect(makeCrossRowNavigation(row,3,'unknown:[]',source,'candidate')).toBeNull();
  expect(makeCrossRowNavigation(row,3,key,{...source,label:{...label,x:999}},'candidate')).toBeNull();
  expect(makeCrossRowNavigation(row,3,key,{...excerpt,documentId:'bad'},'candidate')).toBeNull();
 });
});
