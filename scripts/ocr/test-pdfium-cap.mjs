import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {PDFiumLibrary} from '@hyzyla/pdfium';
import {capPdfiumMemory,PDFIUM_MAX_PAGES} from './cap-pdfium-memory.mjs';
const require=createRequire(import.meta.url);
const original=await readFile(require.resolve('@hyzyla/pdfium/pdfium.wasm'));
const capped=capPdfiumMemory(original);
const changed=Buffer.from(original);changed[9]^=1;
assert.throws(()=>capPdfiumMemory(changed),/Unexpected/);
let memory;
// Use real PDFium initialization so every native import is supplied by its vendor glue.
const library=await PDFiumLibrary.init({instantiateWasm:(imports,receive)=>{
 const compiledModule=new WebAssembly.Module(capped),instance=new WebAssembly.Instance(compiledModule,imports);
 memory=Object.values(instance.exports).find(x=>x instanceof WebAssembly.Memory);
 receive(instance,compiledModule);
 return instance.exports;
}});
assert(memory instanceof WebAssembly.Memory);
const pages=memory.buffer.byteLength/65536;
assert(pages<=PDFIUM_MAX_PAGES);
assert.throws(()=>memory.grow(PDFIUM_MAX_PAGES-pages+1),RangeError);
assert.equal(memory.buffer.byteLength/65536,pages);
library.destroy();
console.log('Real capped WASM instantiated; over-ceiling memory.grow refused, memory unchanged.');
