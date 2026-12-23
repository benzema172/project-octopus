"use client";
import {useEffect,useRef,useState} from "react";
import {fetchSemanticAsset,localSemanticItems,validateSemanticRows,SEMANTIC_BYTES,SEMANTIC_PATH,SEMANTIC_MAX_ITEMS,SEMANTIC_MAX_QUERY,type SemanticCase,type SemanticRow} from "@/lib/tenders/local-semantic";
import styles from "./TenderLoop.module.css";

export default function TenderSemanticSearch({cases,onSelect}:{cases:SemanticCase[];onSelect:(id:string)=>void}){
 const [state,setState]=useState<"idle"|"loading"|"ready"|"ranking">("idle"),[count,setCount]=useState(0),[query,setQuery]=useState(""),[error,setError]=useState(""),[scored,setScored]=useState<SemanticRow[]|null>(null);
 const worker=useRef<Worker|null>(null),abort=useRef<AbortController|null>(null),alive=useRef(false),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const latest=useRef<Set<string>>(new Set());
 function clearTimer(){if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}}
 function release(){abort.current?.abort();abort.current=null;worker.current?.terminate();worker.current=null;clearTimer();}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;abort.current?.abort();worker.current?.terminate();worker.current=null;if(timer.current!==null)clearTimeout(timer.current);};},[]);
 function fail(message:string){release();if(alive.current){setError(message);setState("idle");setScored(null);}}
 async function prepare(){
  if(state!=="idle")return;
  setState("loading");setError("");setCount(0);setScored(null);const ctrl=new AbortController();abort.current=ctrl;
  timer.current=setTimeout(()=>fail("Przekroczono czas pobierania lub przygotowania modelu."),120_000);
  let progress=0;const received=(bytes:number)=>{progress+=bytes;if(alive.current&&!ctrl.signal.aborted)setCount(progress);};
  try{
   const weights=await fetchSemanticAsset("model.safetensors",ctrl.signal,received);
   const tokenizer=await fetchSemanticAsset("tokenizer.json",ctrl.signal,received);
   if(!alive.current||ctrl.signal.aborted)return;
   const local=new Worker(SEMANTIC_PATH+"worker.mjs",{type:"module"});worker.current=local;
   local.onerror=()=>fail("Nie można uruchomić lokalnego modelu na tym urządzeniu.");
   local.onmessage=({data})=>{
    if(worker.current!==local||!alive.current)return;
    if(data?.kind==="ready"){clearTimer();abort.current=null;setState("ready");}
    else if(data?.kind==="result"){try{setScored(validateSemanticRows(data.rows,latest.current));clearTimer();setState("ready");}catch{fail("Model zwrócił nieprawidłowe dane.");}}
    else fail("Błąd lokalnych obliczeń modelu.");
   };
   local.postMessage({kind:"prepare",weights,tokenizer},[weights,tokenizer]);
  }catch(e){if(!ctrl.signal.aborted&&alive.current)fail(e instanceof Error?e.message:"Błąd przygotowania modelu.");}
 }
 function analyze(event:React.FormEvent){
  event.preventDefault();if(!worker.current||state!=="ready"||query.trim().length<3)return;
  const items=localSemanticItems(cases);
  latest.current=new Set(items.map(item=>item.id));setState("ranking");setScored(null);setError("");
  timer.current=setTimeout(()=>fail("Przekroczono czas lokalnego porównania."),15_000);
  try{worker.current.postMessage({kind:"rank",query,items});}catch{fail("Nie udało się uruchomić porównania.");}
 }
 return <details className={styles.panel}><summary>AI lokalne · podobieństwo semantyczne wczytanych ofert (PL/EN)</summary><div className={styles.stack}>
  <p className={styles.muted}>Bezpłatny model Sentence Transformers (statyczne embeddingi, 128 wymiarów) działa lokalnie na CPU, bez kluczy, specjalnej przeglądarki Chrome ani Ollama. Po wyraźnym kliknięciu pobiera ok. 15 MB wag i słownika wyłącznie z Octopusa. Treść zapytania i nazw postępowań nie jest przesyłana. Porównanie obejmuje maks. 100 wczytanych na tej stronie postępowań; nie zastępuje skanera ani zwykłej wyszukiwarki i nie ukrywa pozostałych przetargów. Model podobieństwa może błędnie rozpoznawać sens całych zdań i nie jest modelem generatywnym.</p>
  <a href="/tender-semantic-v1/NOTICE.txt" target="_blank" rel="noreferrer">Model, wersja i licencja Apache-2.0</a>
  {state==="idle"&&<button type="button" className={styles.primary} onClick={()=>void prepare()}>Pobierz i przygotuj bezpłatny model (15 MB)</button>}
  {state==="loading"&&<p role="status">Przygotowanie: {Math.round(count/SEMANTIC_BYTES*100)}% <progress value={count} max={SEMANTIC_BYTES}/></p>}
  {state!=="idle"&&<button type="button" className={styles.button} onClick={()=>{release();setState("idle");setScored(null);setError("");}}>Zwolnij model / anuluj</button>}
  {state==="ready"||state==="ranking"?<form className={styles.stack} onSubmit={analyze}><label>Opisz poszukiwane roboty<input type="search" value={query} maxLength={SEMANTIC_MAX_QUERY} disabled={state==="ranking"} onChange={e=>{setQuery(e.currentTarget.value);setScored(null);}} placeholder="np. modernizacja systemu grzewczego"/></label><button className={styles.primary} disabled={state==="ranking"||query.trim().length<3||!cases.length}>{state==="ranking"?"Porównuję lokalnie…":`Porównaj z ${Math.min(cases.length,SEMANTIC_MAX_ITEMS)} wczytanymi postępowaniami`}</button></form>:null}
  {error&&<p role="alert">{error}</p>}
  {scored&&<section aria-label="Wynik podobieństwa semantycznego"><p>Podobieństwo cosinusowe −1 do 1 (nie prawdopodobieństwo udziału ani pewność). Im wyższa wartość, tym bliższe znaczenie wg modelu. Wynik orientacyjny.</p>
   <ol>{scored.map(row=>{const found=cases.find(c=>c.id===row.id);return found?<li key={row.id}><button className={styles.button} type="button" onClick={()=>onSelect(row.id)}>{found.title}</button> <strong>{row.score.toFixed(3)}</strong></li>:null;})}</ol>{!scored.length&&<p>Nie uzyskano wektorów podobieństwa.</p>}</section>}
 </div></details>;
}
