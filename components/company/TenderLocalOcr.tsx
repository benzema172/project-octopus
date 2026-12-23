"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {LOCAL_OCR_MAX_BYTES,LOCAL_OCR_TIMEOUT_MS,validateOcrImage,describeOcrSourcePage} from "@/lib/tenders/local-ocr";
import styles from "./TenderLoop.module.css";

type Preview={name:string;sha256:string;text:string;truncated:boolean;sourcePage:string};
export default function TenderLocalOcr({busy,onSave}:{busy:boolean;onSave:(doc:{title:string;source_url:string|null;content_excerpt:string})=>Promise<boolean>}){
 const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<Preview|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const [sourcePage,setSourcePage]=useState(""),[sourceTotal,setSourceTotal]=useState("");
 const cancel=useRef<(()=>void)|null>(null),alive=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;cancel.current?.();};},[]);
 async function extract(event:FormEvent){
  event.preventDefault();if(!file||loading||busy)return;
  setLoading(true);setError("");setPreview(null);
  try{
   if(file.size>LOCAL_OCR_MAX_BYTES)throw Error("Plik przekracza 2 MB.");
   const sourcePageLabel=describeOcrSourcePage(sourcePage,sourceTotal);
   const bytes=await file.arrayBuffer();validateOcrImage(bytes);
   const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
   if(!alive.current)return;
   const result=await new Promise<{text:string;truncated:boolean}>((resolve,reject)=>{
    const worker=new Worker("/tender-ocr-v7/run.js");let finished=false;
    const finish=(failure:string|null,result?:{text:string;truncated:boolean})=>{
     if(finished)return;finished=true;clearTimeout(timer);worker.terminate();cancel.current=null;
     if(failure||!result)reject(Error(failure||"Nieprawidłowy wynik OCR."));else resolve(result);
    };
    const timer=setTimeout(()=>finish("Przekroczono limit 60 sekund. Wybierz mniejszy obraz."),LOCAL_OCR_TIMEOUT_MS);
    cancel.current=()=>finish("Anulowano odczyt.");
    worker.onerror=()=>finish("Nie udało się uruchomić lokalnego OCR.");
    worker.onmessage=({data})=>typeof data?.text==="string"?finish(null,{text:data.text.slice(0,17000),truncated:!!data.truncated}):finish("Nie udało się lokalnie odczytać obrazu.");
    worker.postMessage({bytes},[bytes]);
   });
   if(!result.text.trim())throw Error("Nie wykryto tekstu. Spróbuj wyraźniejszego obrazu.");
   if(alive.current)setPreview({name:file.name,sha256,sourcePage:sourcePageLabel,...result});
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:"Błąd lokalnego OCR.");}finally{if(alive.current)setLoading(false);}
 }
 return <details className={styles.listItem}><summary>OCR lokalny (PNG/JPEG · polski i angielski)</summary>
 <p className={styles.muted}>Bezpłatny odczyt jednej strony na urządzeniu w przeglądarce. Silnik i słowniki pobierane są z Octopusa, nie wysyłamy obrazu do serwera ani dostawcy AI. Maks. 2 MB i 4 megapiksele. Dopiero zaakceptowany tekst zostanie zapisany w dokumentacji. PDF nie jest otwierany przez ten silnik. Skan PDF: wyeksportuj wybraną stronę lub wykonaj czytelny zrzut całej strony w swoim lokalnym czytniku PDF, zapisz ją jako PNG/JPEG i opcjonalnie podaj numer strony. Odczyt i suma kontrolna dotyczą wyłącznie obrazu.</p>
 <form onSubmit={extract} className={styles.stack}><label>Obraz strony<input type="file" accept=".png,.jpg,.jpeg" disabled={busy||loading} onChange={e=>{setFile(e.currentTarget.files?.[0]??null);setSourcePage("");setSourceTotal("");setPreview(null);setError("");}}/></label><label>Numer strony dokumentu (opcjonalny)<input type="number" min="1" max="10000" step="1" value={sourcePage} disabled={busy||loading} onChange={e=>{setSourcePage(e.currentTarget.value);setPreview(null);}}/></label><label>Liczba stron dokumentu (opcjonalna)<input type="number" min="1" max="10000" step="1" value={sourceTotal} disabled={busy||loading} onChange={e=>{setSourceTotal(e.currentTarget.value);setPreview(null);}}/></label><button className={styles.primary} disabled={!file||busy||loading}>{loading?"Odczytuję lokalnie…":"Odczytaj do podglądu"}</button></form>
 {loading&&<button type="button" onClick={()=>cancel.current?.()}>Anuluj OCR</button>}{error&&<p role="alert">{error}</p>}
 {preview&&<div className={styles.stack}><p><strong>{preview.name}</strong> · {preview.sourcePage} · pewność nieustalona</p><p role="status">Wyciąg wymaga kontroli człowieka.{preview.truncated?" Wynik skrócony.":""}</p>
 <textarea aria-label="Podgląd lokalnego OCR" value={preview.text} rows={8} readOnly/>
 <button type="button" className={styles.primary} disabled={loading||busy} onClick={async()=>{setLoading(true);try{const ok=await onSave({title:preview.name.slice(0,165)+" — OCR lokalny · "+preview.sourcePage,source_url:null,content_excerpt:`[Wyciąg OCR: ${preview.sourcePage}; SHA-256 obrazu: ${preview.sha256}; Tesseract lokalnie (pol+eng); pewność nieustalona; ${preview.truncated?"wynik skrócony; ":""}wymaga weryfikacji; nie pełna dokumentacja]\n${preview.text}`});if(ok)setPreview(null);}catch{setError("Nie udało się zapisać wyciągu.");}finally{setLoading(false);}}}>Zapisz zaakceptowany wyciąg lokalny</button></div>}</details>;
}
