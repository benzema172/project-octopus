import {describe,it,expect} from 'vitest';
import {validatePdfPreview,compareEligibility,comparisonSize,heatmap,scaleDenominator} from '../lib/tenders/pdf-page-compare';
const g={originalWidth:600,originalHeight:800,width:1500,height:2000};
function jpeg(w:number,h:number){const b=new ArrayBuffer(24);const d=new DataView(b);d.setUint16(0,0xffd8);d.setUint16(2,0xffc0);d.setUint16(4,17);d.setUint8(6,8);d.setUint16(7,h);d.setUint16(9,w);return b;}
describe('local PDF page comparison',()=>{
 it('validates actual geometry, raster and selected page',()=>{
  const result={image:jpeg(g.width,g.height),pageCount:2,geometry:g};
  expect(validatePdfPreview(result,2).geometry).toEqual(g);
  expect(()=>validatePdfPreview(result,3)).toThrow();
  expect(()=>validatePdfPreview({...result,geometry:{...g,width:2}},1)).toThrow();
  expect(()=>validatePdfPreview({...result,geometry:{...g,originalWidth:100}},1)).toThrow();
  expect(()=>validatePdfPreview({...result,geometry:undefined},1)).toThrow();
 });
 it('requires identical geometry and explicit equal declared scales and alignment',()=>{
  expect(compareEligibility(g,g,'100','100',true)).toBe(null);
  expect(compareEligibility(g,{...g,width:g.width+1},'100','100',true)).toContain('rozmiary');
  expect(compareEligibility(g,{...g,originalWidth:601},'100','100',true)).toContain('rozmiary');
  expect(compareEligibility(g,g,'100','50',true)).toContain('różne');
  expect(compareEligibility(g,g,'','100',true)).toContain('skale');
  expect(compareEligibility(g,g,'100','100',false)).toContain('Potwierdź');
  for(const x of ['','0','1e2','1.5','100000','-1'])expect(scaleDenominator(x)).toBe(null);
 });
 it('bounds downsample and rejects invalid geometry',()=>{
  const size=comparisonSize(2000,2000);expect(size).toEqual({width:1000,height:1000});
  expect(comparisonSize(300,400)).toEqual({width:300,height:400});
  expect(()=>comparisonSize(5000,5000)).toThrow();
 });
 it('marks pixel differences without treating them as geometry',()=>{
  const a=new Uint8ClampedArray([255,255,255,255,0,0,0,255,40,40,40,255]);
  const b=new Uint8ClampedArray([255,255,255,255,80,0,0,255,60,60,60,255]);
  const r=heatmap(a,b,55);expect(r.changed).toBe(1);expect(r.total).toBe(3);expect(Array.from(r.pixels.slice(4,8))).toEqual([219,39,119,255]);
  expect(heatmap(a,a,55).changed).toBe(0);
  expect(()=>heatmap(a,b,0)).toThrow();expect(()=>heatmap(a,b.slice(0,4),55)).toThrow();
 });
});
