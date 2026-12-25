/* Dedicated, disposable worker. A nested Tesseract worker is destroyed with this owner even during startup. */
self.onmessage = async ({ data }) => {
 let worker;
 try {
  if(!(data?.bytes instanceof ArrayBuffer)||data.bytes.byteLength>2*1024*1024||data.bytes.byteLength===0)throw Error("Nieprawidłowy obraz.");
  const root=new URL(".",self.location.href).href;
  importScripts(root+"tesseract.min.js");
  worker=await self.Tesseract.createWorker(["pol","eng"],1,{
   workerPath:root+"worker.min.js",corePath:root+"tesseract-core-lstm.wasm.js",
   langPath:root,workerBlobURL:false,cacheMethod:"none",gzip:true
  });
  if(data.layout===true){
   importScripts(root+"layout-lines.js");
   await worker.setParameters({tessedit_pageseg_mode:self.Tesseract.PSM.SPARSE_TEXT});
  }
  const result=data.layout===true?await worker.recognize(new Uint8Array(data.bytes),{},{text:true,blocks:true}):await worker.recognize(new Uint8Array(data.bytes));
  const text=String(result.data.text||"").trim();
  self.postMessage({text:text.slice(0,17000),truncated:text.length>17000,...(data.layout===true?{layout:self.extractTenderOcrLines(result.data.blocks)}:{})});
 }catch{self.postMessage({error:"Nie udało się odczytać obrazu lokalnie."});}
 finally{if(worker)await worker.terminate();}
};
