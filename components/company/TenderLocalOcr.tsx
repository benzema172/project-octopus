"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {LOCAL_OCR_MAX_BYTES,LOCAL_OCR_TIMEOUT_MS,validateOcrImage,describeOcrSourcePage,isOcrPdf,validateOcrPdf,LOCAL_OCR_PDF_MAX_BYTES,LOCAL_OCR_PDF_MAX_PAGES} from "@/lib/tenders/local-ocr";
import styles from "./TenderLoop.module.css";

type Preview={name:string;sha256:string;text:string;truncated:boolean;sourcePage:string;isPdf:boolean};
export default function TenderLocalOcr({busy,onSave}:{busy:boolean;onSave:(doc:{title:string;source_url:string|null;content_excerpt:string})=>Promise<boolean>}){
 const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<Preview|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const [sourcePage,setSourcePage]=useState(""),[sourceTotal,setSourceTotal]=useState("");
 const pdf=!!file&&isOcrPdf(file);
 const cancel=useRef<(()=>void)|null>(null),alive=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;cancel.current?.();};},[]);
 async function extract(event:FormEvent){
  event.preventDefault();if(!file||loading||busy)return;
  setLoading(true);setError("");setPreview(null);
  try{
   if(file.size>(pdf?LOCAL_OCR_PDF_MAX_BYTES:LOCAL_OCR_MAX_BYTES))throw Error(pdf?"Plik PDF przekracza 10 MB.":"Plik przekracza 2 MB.");
   const bytes=await file.arrayBuffer();
   const pageNumber=pdf?validateOcrPdf(bytes,sourcePage):null;
   if(!pdf)validateOcrImage(bytes);
   const sourcePageLabel=pdf?"":describeOcrSourcePage(sourcePage,sourceTotal);
   const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
   if(!alive.current)return;
   const result=await new Promise<{text:string;truncated:boolean;pageCount?:number}>((resolve,reject)=>{
    const worker=pdf?new Worker("/tender-ocr-v7/pdf-run.mjs",{type:"module"}):new Worker("/tender-ocr-v7/run.js");let finished=false;
    const finish=(failure:string|null,result?:{text:string;truncated:boolean;pageCount?:number})=>{
     if(finished)return;finished=true;clearTimeout(timer);worker.terminate();cancel.current=null;
     if(failure||!result)reject(Error(failure||"Nieprawidłowy wynik OCR."));else resolve(result);
    };
    const timer=setTimeout(()=>finish("Przekroczono limit 60 sekund. Wybierz mniejszy plik lub obraz."),LOCAL_OCR_TIMEOUT_MS);
    cancel.current=()=>finish("Anulowano odczyt.");
    worker.onerror=()=>finish("Nie udało się uruchomić lokalnego OCR.");
    worker.onmessage=({data})=>typeof data?.text==="string"?finish(null,{text:data.text.slice(0,17000),truncated:!!data.truncated,pageCount:data.pageCount}):finish(pdf&&typeof data?.error==="string"?data.error:"Nie udało się lokalnie odczytać obrazu.");
    worker.postMessage({bytes,pageNumber},[bytes]);
   });
   if(!result.text.trim())throw Error("Nie wykryto tekstu. Spróbuj wyraźniejszego obrazu.");
   if(pdf&&(pageNumber===null||typeof result.pageCount!=="number"||!Number.isInteger(result.pageCount)||result.pageCount<pageNumber||result.pageCount>LOCAL_OCR_PDF_MAX_PAGES))throw Error("Nieprawidłowa liczba stron PDF.");
   if(alive.current)setPreview({name:file.name,sha256,sourcePage:pdf?`strona ${pageNumber}/${result.pageCount} (z PDF)`:sourcePageLabel,isPdf:pdf,...result});
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:"Błąd lokalnego OCR.");}finally{if(alive.current)setLoading(false);}
 }
 return <details className={styles.listItem}><summary>OCR lokalny (PDF/PNG/JPEG · polski i angielski)</summary>
 <p className={styles.muted}>Bezpłatny odczyt jednej strony na urządzeniu w przeglądarce. Silnik i słowniki pobierane są z Octopusa, nie wysyłamy obrazu do serwera ani dostawcy AI. PNG/JPEG maks. 2 MB i 4 megapiksele; PDF maks. 10 MB i 200 stron. Wybierz jedną stronę PDF do odczytu. PDFium renderuje lokalnie w izolowanym workerze z limitem pamięci liniowej 256 MiB i ograniczeniem obrazu do 4 megapikseli. Odczyt może nie udać się dla zaszyfrowanego lub złożonego PDF; użyj wtedy obrazu strony. Dopiero zaakceptowany tekst zostanie zapisany w dokumentacji.</p>
 <form onSubmit={extract} className={styles.stack}><label>Dokument lub obraz strony<input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy||loading} onChange={e=>{setFile(e.currentTarget.files?.[0]??null);setSourcePage("");setSourceTotal("");setPreview(null);setError("");}}/></label><label>{pdf?"Numer strony PDF (wymagany)":"Numer strony dokumentu (opcjonalny)"}<input type="number" min="1" max={pdf?LOCAL_OCR_PDF_MAX_PAGES:10000} required={pdf} step="1" value={sourcePage} disabled={busy||loading} onChange={e=>{setSourcePage(e.currentTarget.value);setPreview(null);}}/></label>{!pdf&&<label>Liczba stron dokumentu (opcjonalna)<input type="number" min="1" max="10000" step="1" value={sourceTotal} disabled={busy||loading} onChange={e=>{setSourceTotal(e.currentTarget.value);setPreview(null);}}/></label>}<button className={styles.primary} disabled={!file||busy||loading||(pdf&&!sourcePage)}>{loading?"Odczytuję lokalnie…":"Odczytaj do podglądu"}</button></form>
 {loading&&<button type="button" onClick={()=>cancel.current?.()}>Anuluj OCR</button>}{error&&<p role="alert">{error}</p>}
 {preview&&<div className={styles.stack}><p><strong>{preview.name}</strong> · {preview.sourcePage} · pewność nieustalona</p><p role="status">Wyciąg wymaga kontroli człowieka.{preview.truncated?" Wynik skrócony.":""}</p>
 <textarea aria-label="Podgląd lokalnego OCR" value={preview.text} rows={8} readOnly/>
 <button type="button" className={styles.primary} disabled={loading||busy} onClick={async()=>{setLoading(true);try{const ok=await onSave({title:preview.name.slice(0,165)+" — OCR lokalny · "+preview.sourcePage,source_url:null,content_excerpt:`[Wyciąg OCR: ${preview.sourcePage}; SHA-256 ${preview.isPdf?"PDF":"obrazu"}: ${preview.sha256}; ${preview.isPdf?"PDFium i ":""}Tesseract lokalnie (pol+eng); pewność nieustalona; ${preview.truncated?"wynik skrócony; ":""}wymaga weryfikacji; nie pełna dokumentacja]\n${preview.text}`});if(ok)setPreview(null);}catch{setError("Nie udało się zapisać wyciągu.");}finally{setLoading(false);}}}>Zapisz zaakceptowany wyciąg lokalny</button></div>}</details>;
}
