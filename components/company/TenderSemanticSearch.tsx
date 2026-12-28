"use client";
import {useEffect,useRef,useState} from "react";
import {collectSemanticCandidates,fetchSemanticAsset,localSemanticItems,validateSemanticRows,SEMANTIC_BYTES,SEMANTIC_PATH,SEMANTIC_MAX_ITEMS,SEMANTIC_MAX_QUERY,SEMANTIC_MAX_CANDIDATES,type SemanticCoverage,type SemanticIndexPage,type SemanticRow} from "@/lib/tenders/local-semantic";
import styles from "./TenderLoop.module.css";
import TenderLocalCrossCheck from "./TenderLocalCrossCheck";

type Scan={coverage:SemanticCoverage;query:string;both:boolean;offset:number;rows:SemanticRow[]};
export default function TenderSemanticSearch({hasTextFilter,readPage,onSelect}:{hasTextFilter:boolean;readPage:(cursor:string|null,signal:AbortSignal,includeText:boolean)=>Promise<SemanticIndexPage>;onSelect:(id:string)=>void}){
 const [state,setState]=useState<"idle"|"loading"|"ready"|"reading"|"ranking">("idle"),[count,setCount]=useState(0),[query,setQuery]=useState(""),[error,setError]=useState(""),[result,setResult]=useState<{coverage:SemanticCoverage;rows:SemanticRow[];query:string;both:boolean}|null>(null),[includeText,setIncludeText]=useState(false),[progress,setProgress]=useState({done:0,total:0}),[showAll,setShowAll]=useState(false),[both,setBoth]=useState(false);
 const worker=useRef<Worker|null>(null),abort=useRef<AbortController|null>(null),alive=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null),scan=useRef<Scan|null>(null);
 function clearTimer(){if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}}
 function release(){abort.current?.abort();abort.current=null;worker.current?.terminate();worker.current=null;scan.current=null;clearTimer();}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;abort.current?.abort();worker.current?.terminate();worker.current=null;scan.current=null;if(timer.current!==null)clearTimeout(timer.current);};},[]);
 function fail(message:string){release();if(alive.current){setError(message);setState("idle");setResult(null);}}
 function sendBatch(local:Worker,current:Scan){const items=localSemanticItems(current.coverage.cases.slice(current.offset,current.offset+SEMANTIC_MAX_ITEMS));local.postMessage({kind:"rank",query:current.query,items});}
 async function prepare(){
  if(state!=="idle")return;
  setState("loading");setError("");setCount(0);setResult(null);const ctrl=new AbortController();abort.current=ctrl;
  timer.current=setTimeout(()=>fail("Przekroczono czas pobierania lub przygotowania modelu."),120_000);
  let receivedBytes=0;const received=(bytes:number)=>{receivedBytes+=bytes;if(alive.current&&!ctrl.signal.aborted)setCount(receivedBytes);};
  try{
   const weights=await fetchSemanticAsset("model.safetensors",ctrl.signal,received);
   const tokenizer=await fetchSemanticAsset("tokenizer.json",ctrl.signal,received);
   if(!alive.current||ctrl.signal.aborted)return;
   const local=new Worker(SEMANTIC_PATH+"worker.mjs",{type:"module"});worker.current=local;
   local.onerror=()=>fail("Nie można uruchomić lokalnego modelu na tym urządzeniu.");
   local.onmessage=({data})=>{
    if(worker.current!==local||!alive.current)return;
    if(data?.kind==="ready"){clearTimer();abort.current=null;setState("ready");}
    else if(data?.kind==="result"&&scan.current){try{
     const current=scan.current,ids=new Set(current.coverage.cases.slice(current.offset,current.offset+SEMANTIC_MAX_ITEMS).map(item=>item.id));
     current.rows.push(...validateSemanticRows(data.rows,ids));current.offset+=ids.size;
     setProgress({done:current.offset,total:current.coverage.cases.length});
     if(current.offset<current.coverage.cases.length)sendBatch(local,current);
     else{setResult({coverage:current.coverage,query:current.query,both:current.both,rows:current.rows.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))});scan.current=null;clearTimer();setState("ready");}
    }catch{fail("Model zwrócił nieprawidłowe dane.");}}
    else fail("Błąd lokalnych obliczeń modelu.");
   };
   local.postMessage({kind:"prepare",weights,tokenizer},[weights,tokenizer]);
  }catch(e){if(!ctrl.signal.aborted&&alive.current)fail(e instanceof Error?e.message:"Błąd przygotowania modelu.");}
 }
 async function analyze(event:React.FormEvent){
  event.preventDefault();const local=worker.current;if(!local||state!=="ready"||query.trim().length<3)return;
  setState("reading");setResult(null);setShowAll(false);setError("");setProgress({done:0,total:0});
  const ctrl=new AbortController();abort.current=ctrl;timer.current=setTimeout(()=>{ctrl.abort();fail("Przekroczono czas odczytu indeksu lub lokalnego porównania.");},60_000);
  try{
   const coverage=await collectSemanticCandidates((cursor,signal)=>readPage(cursor,signal,includeText),ctrl.signal,(done,total)=>{if(alive.current&&!ctrl.signal.aborted)setProgress({done,total});});
   if(!alive.current||ctrl.signal.aborted||worker.current!==local)return;
   abort.current=null;
   if(!coverage.cases.length){clearTimer();setResult({coverage,query,both,rows:[]});setState("ready");return;}
   scan.current={coverage,query,both,offset:0,rows:[]};setState("ranking");setProgress({done:0,total:coverage.cases.length});sendBatch(local,scan.current);
  }catch(e){if(!ctrl.signal.aborted&&alive.current){abort.current=null;clearTimer();setError(e instanceof Error?e.message:"Nie udało się odczytać indeksu.");setState("ready");}}
 }
 const busy=state==="reading"||state==="ranking";
 return <details className={styles.panel}><summary>AI lokalne · wyszukiwanie znaczeniowe przetargów (PL/EN)</summary><div className={styles.stack}>
  <p className={styles.muted}>Bezpłatny model Sentence Transformers (statyczne embeddingi, 128 wymiarów) działa lokalnie na CPU, bez kluczy, specjalnej przeglądarki Chrome ani Ollama. Po wyraźnym kliknięciu pobiera ok. 15 MB wag i słownika wyłącznie z Octopusa. Opis zapytania AI nie opuszcza urządzenia. Porównanie pobiera maks. {SEMANTIC_MAX_CANDIDATES} rekordów z istniejącego rejestru firmy, od pierwszej strony, z zachowaniem filtrów etapu, terminu, lokalizacji i promienia. Porównuje tytuł i zapisany powód dopasowania, nie pełne dokumenty. Nie uruchamia skanera ani nie zmienia listy. Model może błędnie rozpoznawać sens zdań i nie jest modelem generatywnym.</p>
  <a href="/tender-semantic-v1/NOTICE.txt" target="_blank" rel="noreferrer">Model, wersja i licencja Apache-2.0</a>
  {state==="idle"&&<button type="button" className={styles.primary} onClick={()=>void prepare()}>Pobierz i przygotuj bezpłatny model (15 MB)</button>}
  {state==="loading"&&<p role="status">Przygotowanie: {Math.round(count/SEMANTIC_BYTES*100)}% <progress value={count} max={SEMANTIC_BYTES}/></p>}
  {state!=="idle"&&<button type="button" className={styles.button} onClick={()=>{release();setState("idle");setResult(null);setError("");}}>Zwolnij model / anuluj</button>}
  {state==="ready"||busy?<form className={styles.stack} onSubmit={analyze}><label>Opisz poszukiwane roboty<input type="search" value={query} maxLength={SEMANTIC_MAX_QUERY} disabled={busy} onChange={e=>{setQuery(e.currentTarget.value);setResult(null);setBoth(false);}} placeholder="np. modernizacja systemu grzewczego"/></label>{hasTextFilter&&<label className={styles.check}><input type="checkbox" checked={includeText} disabled={busy} onChange={e=>{setIncludeText(e.currentTarget.checked);setResult(null);setBoth(false);}}/>Uwzględnij także tekstowy filtr listy (domyślnie AI szuka również po synonimach poza nim)</label>}<label className={styles.check}><input type="checkbox" checked={both} disabled={busy} onChange={e=>setBoth(e.currentTarget.checked)}/> Porównaj automatycznie także modelem Shimmer (+34 MB)</label><button className={styles.primary} disabled={busy||query.trim().length<3}>{state==="reading"?"Wczytuję zakres rejestru…":state==="ranking"?"Porównuję lokalnie…":"Znajdź podobne postępowania (do 300)"}</button></form>:null}
  {busy&&<p role="status">{state==="reading"?"Wczytano":"Porównano"}: {progress.done} / {state==="reading"?Math.min(progress.total,SEMANTIC_MAX_CANDIDATES):progress.total} <progress value={progress.done} max={Math.max(1,Math.min(progress.total,SEMANTIC_MAX_CANDIDATES))}/></p>}
  {error&&<p role="alert">{error}</p>}
  {result&&<section aria-label="Wynik podobieństwa semantycznego"><p className={result.coverage.complete?styles.notice:styles.muted}><strong>Pokrycie: {result.coverage.cases.length} z {result.coverage.total} rekordów</strong> · {result.coverage.pages} strony pobierania · {result.rows.length} wektorów. {result.coverage.complete?"Pełny zakres filtrów w czasie odczytu.":"Zakres częściowy: limit lub zmiana rejestru. Nie jest to pełny ranking rynku."}</p><p>Podobieństwo cosinusowe −1 do 1 (nie prawdopodobieństwo udziału ani pewność). Im wyższa wartość, tym bliższe znaczenie wg modelu. Wynik orientacyjny.</p>
   <ol>{(showAll?result.rows:result.rows.slice(0,20)).map(row=>{const found=result.coverage.cases.find(c=>c.id===row.id);return found?<li key={row.id}><button className={styles.button} type="button" onClick={()=>onSelect(row.id)}>{found.title}</button> <strong>{row.score.toFixed(3)}</strong></li>:null;})}</ol>{!result.rows.length&&<p>Nie uzyskano wektorów podobieństwa.</p>}{result.rows.length>20&&<button type="button" className={styles.button} onClick={()=>setShowAll(v=>!v)}>{showAll?"Pokaż 20 najlepszych":`Pokaż wszystkie ${result.rows.length} wyników`}</button>}<TenderLocalCrossCheck query={result.query} items={result.coverage.cases.flatMap((_,i,a)=>i%SEMANTIC_MAX_ITEMS===0?localSemanticItems(a.slice(i,i+SEMANTIC_MAX_ITEMS)):[])} dense={result.rows} autoStart={result.both} onStart={()=>{release();setState("idle");setBoth(false);}} limit={20} renderCandidate={id=>{const found=result.coverage.cases.find(c=>c.id===id);return found?<button className={styles.button} type="button" onClick={()=>onSelect(id)}>{found.title}</button>:null;}}/></section>}
 </div></details>;
}
