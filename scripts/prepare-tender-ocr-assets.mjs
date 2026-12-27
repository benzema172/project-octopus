import { mkdir, copyFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const root = path.dirname(require.resolve("tesseract.js/package.json"));
const core = path.dirname(require.resolve("tesseract.js-core/package.json"));
const data = lang => path.dirname(require.resolve("@tesseract.js-data/"+lang+"/package.json"));
const output = path.join(process.cwd(),"public/tender-ocr-v7");
await mkdir(output,{recursive:true});
const files = [
 ["tesseract.min.js",path.join(root,"dist/tesseract.min.js")],
 ["worker.min.js",path.join(root,"dist/worker.min.js")],
 ["tesseract-core-lstm.wasm.js",path.join(core,"tesseract-core-lstm.wasm.js")],
 ["pol.traineddata.gz",path.join(data("pol"),"4.0.0_best_int/pol.traineddata.gz")],
 ["eng.traineddata.gz",path.join(data("eng"),"4.0.0_best_int/eng.traineddata.gz")],
 ["tesseract.LICENSE.txt",path.join(root,"LICENSE.md")],
 ["tesseract-core.LICENSE.txt",path.join(core,"LICENSE")],
 ["worker.min.js.LICENSE.txt",path.join(root,"dist/worker.min.js.LICENSE.txt")],
 ["tesseract.min.js.LICENSE.txt",path.join(root,"dist/tesseract.min.js.LICENSE.txt")],
 ["run.js",path.join(process.cwd(),"scripts/ocr/run.js")],
 ["layout-lines.js",path.join(process.cwd(),"scripts/ocr/layout-lines.js")]
];
let total=0;
for(const [,source] of files) total+=(await stat(source)).size;
if(total>11*1024*1024) throw Error("Tender OCR: przekroczono budżet zasobów 11 MiB");
for(const [name,source] of files) await copyFile(source,path.join(output,name));
console.log("Tender OCR: zasoby lokalne",total,"B");

// PDFium stays lazy: these assets are fetched only by the direct PDF worker.
const {readFile,writeFile}=await import('node:fs/promises');
const {capPdfiumMemory}=await import('./ocr/cap-pdfium-memory.mjs');
const pdfium=path.dirname(require.resolve('@hyzyla/pdfium/package.json'));
const pdfFiles=[['pdfium-browser.mjs',path.join(pdfium,'dist/index.esm.browser.js')],['pdfium.LICENSE.txt',path.join(pdfium,'LICENSE.md')],['pdfium.THIRD_PARTY_NOTICES.txt',path.join(pdfium,'THIRD_PARTY_NOTICES.md')],['pdf-run.mjs',path.join(process.cwd(),'scripts/ocr/pdf-run.mjs')],['pdf-labels.mjs',path.join(process.cwd(),'scripts/ocr/pdf-labels.mjs')],['pdf-geometry.mjs',path.join(process.cwd(),'scripts/ocr/pdf-geometry.mjs')],['pdf-index-labels.mjs',path.join(process.cwd(),'scripts/ocr/pdf-index-labels.mjs')]];
const capped=capPdfiumMemory(await readFile(path.join(pdfium,'dist/pdfium.wasm')));
let pdfTotal=capped.length;
for(const [,source] of pdfFiles)pdfTotal+=(await stat(source)).size;
if(pdfTotal>6*1024*1024)throw Error('Tender PDF OCR: przekroczono budżet zasobów 6 MiB');
await writeFile(path.join(output,'pdfium-capped.wasm'),capped);
for(const [name,source] of pdfFiles)await copyFile(source,path.join(output,name));
console.log('Tender PDF OCR: zasoby lokalne',pdfTotal,'B');

// IFC is isolated under the same least-privilege WASM asset policy. Loaded only on explicit file selection.
const {capIfcMemory,IFC_JS_SHA256}=await import('./ifc/cap-ifc-memory.mjs');
const {createHash}=await import('node:crypto');
const ifc=path.dirname(require.resolve('web-ifc/web-ifc.wasm'));
const ifcOutput=path.join(output,'ifc-081');await mkdir(ifcOutput,{recursive:true});
const ifcJs=await readFile(path.join(ifc,'web-ifc-api.js'));
if(createHash('sha256').update(ifcJs).digest('hex')!==IFC_JS_SHA256)throw Error('Unexpected IFC browser engine');
const ifcWasm=capIfcMemory(await readFile(path.join(ifc,'web-ifc.wasm')));
const ifcFiles=[['LICENSE.md',path.join(ifc,'LICENSE.md')],['UPSTREAM.txt',path.join(process.cwd(),'scripts/ifc/UPSTREAM.txt')],['inspect.mjs',path.join(process.cwd(),'scripts/ifc/inspect.mjs')],['run.mjs',path.join(process.cwd(),'scripts/ifc/run.mjs')]];
let ifcTotal=ifcJs.length+ifcWasm.length;for(const [,p] of ifcFiles)ifcTotal+=(await stat(p)).size;
if(ifcTotal>9*1024*1024)throw Error('Tender IFC: limit 9 MiB');
await writeFile(path.join(ifcOutput,'web-ifc-browser.mjs'),ifcJs);await writeFile(path.join(ifcOutput,'web-ifc-capped.wasm'),ifcWasm);
for(const [name,p] of ifcFiles)await copyFile(p,path.join(ifcOutput,name));
console.log('Tender IFC: lokalne zasoby',ifcTotal,'B; 256 MiB maks. WASM');
