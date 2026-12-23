import { createHash } from 'node:crypto';
// 3.0.1 is pinned; upgrading requires review of exact binary, memory declaration and browser tests.
export const PDFIUM_WASM_SHA256='beeaf5bbff216d555fecec7cd486072838c4632a2272d31b52ef1fd05008fe7c';
export const PDFIUM_MAX_PAGES=4096; // WASM pages, 256 MiB linear heap (not PDF page count)
const PAGE_SIZE=65536;
function readU32(bytes,cursor,end=bytes.length){
 let value=0,mult=1;
 for(let i=0;i<5;i++){
  if(cursor.i>=end)throw Error('Truncated WASM ULEB128');
  const b=bytes[cursor.i++]; value+=(b&127)*mult;
  if(b<128){if(value>0xffffffff)throw Error('Invalid WASM u32');return value;}
  mult*=128;
 }
 throw Error('Invalid WASM ULEB128');
}
function encodeU32(n){const out=[];do{const b=n%128;n=Math.floor(n/128);out.push(b|(n?128:0));}while(n);return Buffer.from(out);}
export function capPdfiumMemory(original){
 if(createHash('sha256').update(original).digest('hex')!==PDFIUM_WASM_SHA256||!WebAssembly.validate(original))throw Error('Unexpected PDFium WASM; review pinned release');
 const cursor={i:8};let memorySection;
 while(cursor.i<original.length){
  const start=cursor.i,id=original[cursor.i++],length=readU32(original,cursor),end=cursor.i+length;
  if(end>original.length)throw Error('Invalid WASM section');
  if(id===5){
   if(memorySection)throw Error('Unexpected multiple WASM memory sections');
   const count=readU32(original,cursor,end),flags=readU32(original,cursor,end),min=readU32(original,cursor,end),max=readU32(original,cursor,end);
   // Exactly one defined, non-shared 32-bit memory with explicit min/max. No imports of memory are permitted.
   if(count!==1||flags!==1||min!==287||max!==32768||cursor.i!==end||PDFIUM_MAX_PAGES<min)throw Error('Unexpected PDFium memory limits');
   const payload=Buffer.concat([encodeU32(count),encodeU32(flags),encodeU32(min),encodeU32(PDFIUM_MAX_PAGES)]);
   memorySection={start,end,payload};
  }
  cursor.i=end;
 }
 if(!memorySection||WebAssembly.Module.imports(new WebAssembly.Module(original)).some(x=>x.kind==='memory'))throw Error('Expected only one internal WASM memory');
 const {start,end,payload}=memorySection;
 const capped=Buffer.concat([original.subarray(0,start),Buffer.from([5]),encodeU32(payload.length),payload,original.subarray(end)]);
 if(!WebAssembly.validate(capped))throw Error('Invalid capped PDFium module');
 console.log('PDFium: enforced linear memory ceiling',PDFIUM_MAX_PAGES*PAGE_SIZE,'bytes');
 return capped;
}
