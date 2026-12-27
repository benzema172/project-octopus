import {expect,test} from 'vitest';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {openIfc,preflightIfc,geometryIfc,convertIfcSI,IFC_LIMITS} from '../scripts/ifc/inspect.mjs';
import {capIfcMemory} from '../scripts/ifc/cap-ifc-memory.mjs';
const require=createRequire(import.meta.url),W=require('web-ifc');
const read=name=>readFileSync(new URL('./fixtures/ifc/'+name,import.meta.url));
const sample=read('quantity-sample.ifc').toString();
async function model(bytes,fn){const api=new W.IfcAPI();api.SetBooleanFallback(null);await api.Init(undefined,true);let s;
 try{s=openIfc(api,W,typeof bytes==='string'?new TextEncoder().encode(bytes):bytes);return fn(s.report,api,s.model);}finally{if(s)api.CloseModel(s.model);api.Dispose();}}
test('real native WASM engine reads IFC4 quantities, explicit/project SI and geometry; type Qto is separate',async()=>{
 await model(sample,(r,api,m)=>{
  expect(r.schema).toBe('IFC4');expect(r.entities).toBe(37);expect(r.elements.map(e=>e.id)).toEqual([17,26,31]);
  const a=r.elements.find(e=>e.id===17),b=r.elements.find(e=>e.id===26);
  expect(a.quantities.map(q=>[q.id,q.value,q.unit,q.unitId])).toEqual([[18,2,'m',6],[19,5,'m²',7],[20,1.5,'m³',8],[21,1500,'kg',9],[22,1,'szt.',null]]);
  expect(b.quantities[0]).toMatchObject({value:3,unit:'m',unitId:25,unitSource:'jawna',setId:29,relationId:30});
  expect(r.groups.find(g=>g.type==='IfcWall').rows.find(q=>q.name==='Length')).toMatchObject({sum:5,complete:true,count:2,total:2});
  expect(r.groups.find(g=>g.type==='IfcWall').rows.filter(q=>q.name.includes('SideArea')).map(q=>[q.name,q.sum,q.complete])).toEqual([['NetSideArea',null,false],['GrossSideArea',null,false]]);
  expect(r.types[0]).toMatchObject({id:36,related:[17,26],relations:[37],quantities:[{id:34,value:9,basis:'type'}]});
  const geom=geometryIfc(api,m,r,17);expect(geom.state).toBe('ok');expect(geom.metric).toBe(true);expect(geom.triangles.length).toBe(12);
  expect(geom.bounds.max.map((v,i)=>Math.round((v-geom.bounds.min[i])*1000)/1000)).toEqual([2,2.5,.3]);expect(geometryIfc(api,m,r,26).state).toBe('missing');expect(geometryIfc(api,m,r,31).state).toBe('missing');
 });
});
test('actual IFC2X3 and IFC4X3_ADD2 schemas read separately',async()=>{
 for(const [file,schema] of [['quantity-sample-2x3.ifc','IFC2X3'],['quantity-sample-4x3.ifc','IFC4X3_ADD2']])await model(read(file),(r,api,m)=>{expect(r.schema).toBe(schema);expect(r.elements.length).toBe(3);expect(r.groups.find(g=>g.type==='IfcWall').rows.find(q=>q.name==='Length').sum).toBe(5);expect(geometryIfc(api,m,r,17).state).toBe('ok');});
});
test('duplicate GUID, shared Qto, hierarchy, conflicting quantity and explicit mismatched units cannot produce sums',async()=>{
 const inject=line=>sample.replace('ENDSEC;\nEND-ISO',line+'\nENDSEC;\nEND-ISO');
 const cases=[
  sample.replace('0000000000000000000005','0000000000000000000002'),
  inject("#38=IFCRELAGGREGATES('000000000000000000000C',$,$,$,#17,(#26));"),
  sample.replace('(#17),#23','(#17,#26),#23'),
  inject("#38=IFCQUANTITYLENGTH('Length',$,$,2100.,$);").replace('(#18,#19,#20,#21,#22)','(#18,#19,#20,#21,#22,#38)'),
  sample.replace("IFCQUANTITYLENGTH('Length',$,#25,3.,$)","IFCQUANTITYLENGTH('Length',$,#7,3.,$)")
 ];
 for(const s of cases)await model(s,r=>{const q=r.groups.find(g=>g.type==='IfcWall').rows.find(q=>q.name==='Length');expect(q.sum).toBeNull();expect(q.complete).toBe(false);});
 await model(sample.replace("IFCQUANTITYLENGTH('Length',$,#25,3.,$)","IFCQUANTITYLENGTH('Length',$,#7,3.,$)"),r=>expect(r.elements.find(e=>e.id===26).quantities[0].value).toBeNull());
});
test('STEP preflight rejects malformed, sparse, duplicated, unsupported or oversized source; quoted semicolons and IDs are not references',()=>{
 const bytes=s=>new TextEncoder().encode(s);
 expect(preflightIfc(bytes(sample.replace("'Wall A'","'Wall A; #9999999 ''quoted'''"))).ids.size).toBe(37);
 for(const s of [sample.replace('IFC4','IFC4X1'),sample.replace('#33=IFCCARTESIANPOINT','#300001=IFCCARTESIANPOINT'),sample.replace('#33=IFCCARTESIANPOINT','#32=IFCCARTESIANPOINT'),sample.replace('#33,$','#999,$'),sample.slice(0,-25),sample.replace("'Wall A'","'"+'a'.repeat(270000)+"'"),sample.replace("'Wall A'","'abc\0'"),'{}'])expect(()=>preflightIfc(bytes(s))).toThrow();
 expect(()=>preflightIfc(new Uint8Array(IFC_LIMITS.bytes+1))).toThrow();
 expect(()=>preflightIfc(new Uint8Array([0xff,0xff]))).toThrow();
});
test('physical unit requires exact dimension and known prefix; published WASM has enforced max 256 MiB',()=>{
 const en=value=>({type:3,value});
 expect(convertIfcSI({UnitType:en('AREAUNIT'),Name:en('SQUARE_METRE'),Prefix:en('MILLI')},'AREAUNIT').factor).toBe(1e-6);
 expect(convertIfcSI({UnitType:en('VOLUMEUNIT'),Name:en('CUBIC_METRE'),Prefix:en('CENTI')},'VOLUMEUNIT').factor).toBeCloseTo(1e-6,14);
 expect(convertIfcSI({UnitType:en('MASSUNIT'),Name:en('GRAM'),Prefix:null},'MASSUNIT').factor).toBe(.001);
 expect(convertIfcSI({UnitType:en('AREAUNIT'),Name:en('SQUARE_METRE'),Prefix:null},'LENGTHUNIT')).toBeNull();
 const upstream=readFileSync(require.resolve('web-ifc/web-ifc.wasm'));const cap=capIfcMemory(upstream);expect(WebAssembly.validate(cap)).toBe(true);expect(cap.length).toBeLessThan(upstream.length);
 const corrupted=Buffer.from(upstream);corrupted[20]^=1;expect(()=>capIfcMemory(corrupted)).toThrow();
});
