"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {LOCAL_OCR_PDF_MAX_BYTES,LOCAL_OCR_PDF_MAX_PAGES,LOCAL_OCR_TIMEOUT_MS,validateOcrPdf} from "@/lib/tenders/local-ocr";
import {originalDigest} from "@/lib/tenders/local-originals";
import {createOcrQueue,queueResume,nextOcrPages,queueBegin,queueFinish,queueDocument,queueBeginSave,queueFinishSave,deriveQueueKey,readQueueRecord,sealQueue,unsealQueue,storeQueueRecord,deleteQueueRecord,type OcrQueue,type OcrQueueState} from "@/lib/tenders/ocr-queue";
import s from "./TenderOcrQueue.module.css";
import TenderActivityMark from "./TenderActivityMark";
const LABEL:Record<OcrQueueState,string>={pending:"Nieodczytana",reading:"Odczyt w toku",failed:"Błąd / przerwano",ready:"Do akceptacji",saving:"Zapis w toku",save_unknown:"Zapis niepotwierdzony",accepted:"Zapis potwierdzony"};
type Session={job:OcrQueue,bytes:ArrayBuffer,key:CryptoKey,salt:ArrayBuffer,rev:number};
type WorkerResult={pageCount:number,text?:string,truncated?:boolean};
export default function TenderOcrQueue({scope,busy,onSave}:{scope:string;busy:boolean;onSave:(doc:{title:string;source_url:null;content_excerpt:string})=>Promise<boolean>}){
 const [file,setFile]=useState<File|null>(null),[pass,setPass]=useState(""),[consent,setConsent]=useState(false),[job,setJob]=useState<OcrQueue|null>(null),[selected,setSelected]=useState(1),[working,setWorking]=useState(false),[reading,setReading]=useState(false),[error,setError]=useState(""),[stale,setStale]=useState(false);
 const [remaining,setRemaining]=useState<number|undefined>(undefined);
 const [batch,setBatch]=useState<{planned:number;attempted:number;ready:number;partial:number;failed:number;elapsedMs:number}|null>(null);
 const alive=useRef(false),active=useRef(false),pause=useRef(false),cancel=useRef<(()=>void)|null>(null),session=useRef<Session|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;pause.current=true;cancel.current?.();};},[]);
 const show=(message:string)=>{if(alive.current)setError(message);};
 function lock(){if(active.current||busy)return false;active.current=true;setWorking(true);setError("");return true;}
 function unlock(){active.current=false;if(alive.current){setWorking(false);setReading(false);}}
 function clearSession(){session.current=null;setJob(null);setBatch(null);setSelected(1);setStale(false);setError("");setPass("");setConsent(false);}
 function worker(bytes:ArrayBuffer,page:number|null,remaining=LOCAL_OCR_TIMEOUT_MS):Promise<WorkerResult>{
  return new Promise((resolve,reject)=>{
   const w=new Worker("/tender-ocr-v7/pdf-run.mjs",{type:"module"});let done=false;
   const finish=(message:string|null,result?:WorkerResult)=>{if(done)return;done=true;clearTimeout(timer);w.terminate();cancel.current=null;if(message||!result)reject(Error(message||"Nieprawidłowy wynik OCR."));else resolve(result);};
   const timer=setTimeout(()=>finish("Przekroczono limit 60 sekund na stronę, 180 sekund na partię (czas odczytu z przygotowaniem). Koszt API 0; energia nieustalona."),Math.min(LOCAL_OCR_TIMEOUT_MS,remaining));
   cancel.current=()=>finish("Odczyt przerwany ręcznie.");
   w.onerror=()=>finish("Nie udało się uruchomić lokalnego silnika OCR.");
   w.onmessage=({data})=>{if(typeof data?.pageCount==="number"&&Number.isInteger(data.pageCount)&&data.pageCount>=1&&data.pageCount<=LOCAL_OCR_PDF_MAX_PAGES&&(page===null||typeof data.text==="string"&&typeof data.truncated==="boolean"))finish(null,{pageCount:data.pageCount,text:data.text,truncated:data.truncated});else finish(typeof data?.error==="string"?data.error.slice(0,180):"Nieprawidłowy wynik lokalnego workera.");};
   try{const copy=bytes.slice(0);w.postMessage(page===null?{bytes:copy,scopePages:[1]}:{bytes:copy,pageNumber:page},[copy]);}catch{finish("Nie udało się przekazać strony do lokalnego workera.");}
  });
 }
 async function checkpoint(next:OcrQueue,sess:Session){
  try{const record=await sealQueue(scope,next,sess.rev+1,sess.salt,sess.key);await storeQueueRecord(record,sess.rev);sess.rev=record.rev;sess.job=next;if(alive.current)setJob(next);}
  catch(e){if(alive.current)setStale(true);throw e;}
 }
 async function openQueue(e:FormEvent){
  e.preventDefault();if(!file||!consent||!lock())return;
  try{
   if(file.size>LOCAL_OCR_PDF_MAX_BYTES)throw Error("PDF przekracza 10 MiB.");
   const bytes=await file.arrayBuffer();validateOcrPdf(bytes,"1");const hash=await originalDigest(bytes);
   const record=await readQueueRecord(scope,hash),salt=record?.salt??crypto.getRandomValues(new Uint8Array(16)).buffer,key=await deriveQueueKey(pass,salt);
   if(!alive.current)return;
   if(record){const raw=await unsealQueue(record,scope,hash,bytes.byteLength,key),next=queueResume(raw);const sess={job:next,bytes,key,salt,rev:record.rev};session.current=sess;setJob(next);setSelected(next.rows.find(r=>["ready","save_unknown","pending","failed"].includes(r.state))?.page??1);}
   else{const info=await worker(bytes,null);if(!alive.current)return;const next=createOcrQueue(hash,bytes.byteLength,file.name.slice(0,200),info.pageCount),sess={job:next,bytes,key,salt,rev:0};await checkpoint(next,sess);if(!alive.current)return;session.current=sess;setSelected(1);}
   setPass("");setConsent(false);setStale(false);
  }catch(e){show(e instanceof Error?e.message:"Nie udało się otworzyć kolejki.");}finally{unlock();}
 }
 async function run(pages:number[]){
  const sess=session.current;if(!pages.length||!sess||stale||!lock())return;
  pause.current=false;setReading(true);const started=Date.now(),limit=3*LOCAL_OCR_TIMEOUT_MS;const stats={planned:Math.min(3,pages.length),attempted:0,ready:0,partial:0,failed:0,elapsedMs:0};setBatch(null);setRemaining(stats.planned);
  try{for(const page of pages.slice(0,3)){
    if(pause.current||!alive.current||Date.now()-started>=limit)break;setSelected(page);
    await checkpoint(queueBegin(sess.job,page),sess);if(!alive.current)break;
    let next:OcrQueue;
    try{if(pause.current)throw Error("Odczyt przerwany ręcznie.");const remaining=limit-(Date.now()-started);if(remaining<=0)throw Error("Przekroczono łączny limit 180 s partii.");stats.attempted++;const raw=await worker(sess.bytes,page,remaining);next=queueFinish(sess.job,page,{text:raw.text??"",truncated:raw.truncated===true,pageCount:raw.pageCount});}
    catch(e){next=queueFinish(sess.job,page,null,e instanceof Error?e.message:"Błąd OCR.");}
    if(!alive.current)break;await checkpoint(next,sess);const outcome=next.rows[page-1];if(outcome.state==="ready"){if(outcome.truncated)stats.partial++;else stats.ready++;}else stats.failed++;
    setRemaining(stats.planned-stats.ready-stats.partial-stats.failed);
    if(pause.current)break;
   }
  }catch(e){show(e instanceof Error?e.message:"Nie udało się zapisać postępu.");}finally{if(alive.current){setBatch({...stats,elapsedMs:Date.now()-started});setRemaining(undefined);}unlock();}
 }
 async function accept(page:number){
  const sess=session.current;if(!sess||stale||!lock())return;
  try{const doc=queueDocument(sess.job,page);await checkpoint(queueBeginSave(sess.job,page),sess);
   let ok=false;try{ok=await onSave(doc);}catch{/* response may be lost; never infer success */}
   await checkpoint(queueFinishSave(sess.job,page,ok),sess);if(!ok)show("Zapis niepotwierdzony. Sprawdź dokumentację przed ponowieniem tego samego wyciągu.");
  }catch(e){show(e instanceof Error?e.message:"Nie udało się potwierdzić zapisu.");}finally{unlock();}
 }
 const row=job?.rows[selected-1],disabled=busy||working||stale,counts=job?{pending:job.rows.filter(r=>r.state==="pending").length,failed:job.rows.filter(r=>r.state==="failed").length,ready:job.rows.filter(r=>r.state==="ready"||r.state==="save_unknown").length,accepted:job.rows.filter(r=>r.state==="accepted").length}:null;
 return <details className={s.panel}><summary><b>OCR wielostronicowy z kolejką</b><small>PDF lokalnie · wznawianie stron</small></summary>
 <p>Wybierz dozwolony PDF do 10 MiB i 200 stron. Odczyt działa na urządzeniu, po jednej stronie, maksymalnie trzy na partię i 60 sekund na stronę, 180 sekund na partię (czas odczytu z przygotowaniem). Koszt API 0; energia nieustalona. Wynik każdej strony zapisuję zaszyfrowany w tej przeglądarce. Oryginału nie zapisuję ani nie wysyłam; do wznowienia wybierz dokładnie ten sam plik i hasło. Tylko zaakceptowany tekst trafia do dokumentacji firmy.</p>
 {!job&&<form className={s.stack} onSubmit={openQueue}><label>PDF do kolejki<input type="file" accept=".pdf,application/pdf" disabled={busy||working} onChange={e=>{clearSession();setFile(e.currentTarget.files?.[0]??null);}}/></label><label>Hasło szyfrowania kolejki (12–200 znaków)<input type="password" autoComplete="off" minLength={12} maxLength={200} required disabled={working||busy} value={pass} onChange={e=>setPass(e.target.value)}/></label><label className={s.check}><input type="checkbox" checked={consent} disabled={working||busy} onChange={e=>setConsent(e.target.checked)}/> Mam prawo przetwarzać wybrany PDF i chcę zachować jego zaszyfrowane wyniki lokalnie.</label><button type="submit" disabled={!file||pass.length<12||!consent||working||busy}>{working?"Otwieram kolejkę…":"Utwórz / wznów kolejkę"}</button>{working&&<TenderActivityMark label="Otwieram lokalną kolejkę OCR"/>}</form>}
 {error&&<p role="alert" className={s.error}>{error}</p>}
 {job&&counts&&<div className={s.stack}><div><strong>{job.name}</strong><small>Stron: {job.pageCount} · SHA-256: {job.sha256}</small></div>
 <div className={s.metrics}><span>Nieodczytane <b>{counts.pending}</b></span><span>Błąd <b>{counts.failed}</b></span><span>Do decyzji <b>{counts.ready}</b></span><span>Zapisane <b>{counts.accepted}</b></span></div>
 <div className={s.actions}><button type="button" disabled={disabled||!nextOcrPages(job,"pending").length} onClick={()=>void run(nextOcrPages(job,"pending"))}>Odczytaj następne (maks. 3)</button><button type="button" disabled={disabled||!nextOcrPages(job,"failed").length} onClick={()=>void run(nextOcrPages(job,"failed"))}>Ponów błędne (maks. 3)</button>{reading&&<><TenderActivityMark label="Lokalny OCR w toku" remaining={remaining} detail="Licznik obejmuje wyłącznie tę uruchomioną partię; wynik może wymagać kontroli."/><button type="button" onClick={()=>{pause.current=true;cancel.current?.();}}>Przerwij partię</button></>}</div>
 {batch&&<p role="status">Ostatnia partia: {batch.attempted}/{batch.planned} prób; {batch.ready} gotowych do kontroli, {batch.partial} częściowych, {batch.failed} błędów; {(batch.elapsedMs/1000).toFixed(1)} s. {batch.attempted<batch.planned?"Nieukończona partia. ":""}Koszt API 0; energia nieustalona.</p>}
 <label>Strona do podglądu<select value={selected} disabled={working} onChange={e=>setSelected(Number(e.target.value))}>{job.rows.map(r=><option key={r.page} value={r.page}>{r.page}/{job.pageCount} · {LABEL[r.state]}</option>)}</select></label>
 {row&&<div className={s.page}><strong>Strona {row.page}: {LABEL[row.state]} · prób {row.attempts}</strong>{row.error&&<p>{row.error}</p>}{row.truncated&&<p className={s.warning}>Wynik skrócony. Nie traktuj go jako pełnej treści strony.</p>}{row.text&&<textarea aria-label="Tekst wybranej strony OCR" readOnly rows={8} value={row.text}/>}
 {["pending","failed"].includes(row.state)&&<button type="button" disabled={disabled||row.attempts>=100} onClick={()=>void run([row.page])}>Odczytaj tylko tę stronę</button>}
 {["ready","save_unknown"].includes(row.state)&&<button type="button" disabled={disabled} onClick={()=>void accept(row.page)}>{row.state==="save_unknown"?"Ponów zapis dokładnie tego wyciągu":"Akceptuję tekst tej strony i zapisuję w dokumentacji"}</button>}
 {row.state==="accepted"&&<small>Potwierdzony zapis wyciągu, nie gwarancja bezbłędności OCR.</small>}</div>}
 <small>Wyjście z karty zatrzymuje lokalny worker. Po powrocie wznowisz zapisany stan, a przerwana strona będzie do ponowienia. Limit 12 kolejek w tej przeglądarce, po 8 MiB zaszyfrowanych wyników.</small>
 <div className={s.actions}><button type="button" disabled={working} onClick={()=>{clearSession();setFile(null);}}>Zamknij / wybierz inny PDF</button><button type="button" disabled={working||stale} onClick={async()=>{const sess=session.current;if(!sess||!window.confirm("Usunąć lokalną kolejkę dla tego PDF? Zapisane wyciągi w dokumentacji firmy pozostaną.")||!lock())return;try{await deleteQueueRecord(scope,sess.job.sha256,sess.rev);clearSession();setFile(null);}catch(e){show(e instanceof Error?e.message:"Nie udało się usunąć kolejki.");}finally{unlock();}}}>Usuń lokalną kolejkę</button></div>
 </div>}</details>;
}
