import {describe,it,expect} from 'vitest';
import {calibrate,measure,normalizedClick,manualCorrection,makeTakeoffRow,quantityNumber,MAX_POINTS} from '../lib/tenders/pdf-takeoff';
const g={width:1000,height:500,originalWidth:500,originalHeight:250};
const p=(x:number,y:number)=>({x,y});
describe('manual PDF raster takeoff',()=>{
 it('maps client coordinates independent of display zoom and rejects outside',()=>{
  expect(normalizedClick(60,45,{left:10,top:20,width:200,height:100},g)).toEqual(p(250,125));
  expect(normalizedClick(110,70,{left:10,top:20,width:400,height:200},g)).toEqual(p(250,125));
  expect(()=>normalizedClick(0,0,{left:10,top:20,width:200,height:100},g)).toThrow();
 });
 it('requires explicit nontrivial dimension and unit and records calibration',()=>{
  const c=calibrate(g,[p(0,0),p(100,0)],'500','cm','znany odcinek');
  expect(c.knownMetres).toBe(5);expect(c.metresPerPaperUnit).toBe(.1);
  expect(()=>calibrate(g,[p(0,0),p(10,0)],'5','m','x')).toThrow();
  expect(()=>calibrate(g,[p(0,0),p(100,0)],'5','m','')).toThrow();
  expect(()=>calibrate(g,[p(0,0),p(100,0)],'0','m','x')).toThrow();
 });
 it('calculates polyline and polygon area using the same real scale and preserves units',()=>{
  const c=calibrate(g,[p(0,0),p(100,0)],'5','m','dimension');
  const poly=[p(0,0),p(100,0),p(100,100),p(0,100)];
  expect(measure(g,'length',poly.slice(0,3),c).calculated).toBeCloseTo(10);
  expect(measure(g,'area',poly,c)).toMatchObject({calculated:25,unit:'m²'});
  expect(measure(g,'area',[...poly].reverse(),c).calculated).toBeCloseTo(25);
  expect(measure(g,'area',[p(0,0),p(100,0),p(100,100),p(50,50),p(0,100)],c).calculated).toBeCloseTo(18.75);
  expect(()=>measure(g,'length',poly,null)).toThrow();
 });
 it('compensates raster rounding by converting to original paper coordinates',()=>{
  const k={width:1000,height:499,originalWidth:500,originalHeight:250};
  const c=calibrate(k,[p(0,0),p(1000,0)],'10','m','width');
  expect(measure(k,'length',[p(0,0),p(0,499)],c).calculated).toBeCloseTo(5);
  expect(()=>measure(k,'length',[p(0,0),p(0,499)],{...c,metresPerPaperUnit:1})).toThrow();
 });
 it('rejects self intersections, repeated points, adjacent overlap and zero area',()=>{
  const c=calibrate(g,[p(0,0),p(100,0)],'5','m','x');
  for(const a of [[p(0,0),p(100,100),p(0,100),p(100,0)],[p(0,0),p(100,0),p(100,0),p(0,100)],[p(0,0),p(100,0),p(50,0),p(50,100)],[p(0,0),p(100,0),p(200,0)]])expect(()=>measure(g,'area',a,c)).toThrow();
 });
 it('counts unique points without scale or calibration, bounded by 300',()=>{
  expect(measure(g,'count',[p(1,1),p(2,2),p(3,3)],null)).toMatchObject({calculated:3,unit:'szt.',calibration:null});
  expect(()=>measure(g,'count',[p(1,1),p(1,1)],null)).toThrow();
  expect(()=>measure(g,'count',Array.from({length:MAX_POINTS+1},(_,i)=>p(i,1)),null)).toThrow();
 });
 it('preserves computed value and correction reason without substituting a hidden quantity',()=>{
  const q=makeTakeoffRow(1,' rura ',measure(g,'count',[p(1,1)],null),manualCorrection('2','dodatkowy symbol','count'));
  expect(q).toMatchObject({label:'rura',calculated:1,correction:{value:2,reason:'dodatkowy symbol'}});
  expect(manualCorrection('','','length')).toBeNull();
  expect(()=>manualCorrection('1,5','x','count')).toThrow();expect(()=>manualCorrection('2','','area')).toThrow();
  expect(quantityNumber('2,50')).toBe(2.5);
 });
});
