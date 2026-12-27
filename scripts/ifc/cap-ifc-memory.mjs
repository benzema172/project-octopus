// Source for our one bounded-memory binary transformation; MPL-2.0.
// Upstream web-ifc 0.0.81 source: https://github.com/ThatOpen/engine_web-ifc/tree/43189a7d65cd6e471d3fb674939dd1844ee46ac6
import {createHash} from 'node:crypto';
export const IFC_WASM_SHA256='401f95450d584a8ccacfa7f59572c520e92c87cac3c5842479a7af2a9ecb7569';
export const IFC_JS_SHA256='1de7dbdc6d21addb5ed617ecc0c932830fba8713b290505dd84c0d0836cdb494';
const u32=(a,c,end=a.length)=>{let n=0,f=1;for(let i=0;i<5;i++){if(c.i>=end)throw Error('truncated');const b=a[c.i++];n+=(b&127)*f;if(b<128){if(n>0xffffffff)throw Error('invalid u32');return n;}f*=128;}throw Error('invalid ULEB128');};
const encode=n=>{const a=[];do{const b=n%128;n=Math.floor(n/128);a.push(b|(n?128:0));}while(n);return Buffer.from(a);};
export function capIfcMemory(original){
 if(createHash('sha256').update(original).digest('hex')!==IFC_WASM_SHA256||!WebAssembly.validate(original))throw Error('Unexpected upstream IFC WASM');
 const c={i:8};let memory;
 while(c.i<original.length){const start=c.i,id=original[c.i++],length=u32(original,c),end=c.i+length;if(end>original.length)throw Error('invalid section');if(id===5){
  const count=u32(original,c,end),flags=u32(original,c,end),min=u32(original,c,end),max=u32(original,c,end);
  if(memory||count!==1||flags!==1||min!==256||max!==65536||c.i!==end)throw Error('unexpected memory declaration');
  const payload=Buffer.concat([encode(1),encode(1),encode(256),encode(4096)]);memory={start,end,payload};
 }c.i=end;}
 if(!memory||WebAssembly.Module.imports(new WebAssembly.Module(original)).some(x=>x.kind==='memory'))throw Error('unexpected imported memory');
 const result=Buffer.concat([original.subarray(0,memory.start),Buffer.from([5]),encode(memory.payload.length),memory.payload,original.subarray(memory.end)]);if(!WebAssembly.validate(result))throw Error('invalid capped WASM');return result;
}
