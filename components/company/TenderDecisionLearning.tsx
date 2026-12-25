"use client";
import {useEffect,useRef,useState} from "react";
import {rankFromDecisions,LEARNING_EXAMPLE_LIMIT,type LearningHistory,type LearningExample,type LearningMatch} from "@/lib/tenders/decision-learning";
import {collectSemanticCandidates,type SemanticCoverage,type SemanticIndexPage} from "@/lib/tenders/local-semantic";
import styles from "./TenderLoop.module.css";

const groups={accepted:"Moje Bierz / analiza",rejected:"Moje odrzucenia",award:"Rozstrzygnięte przykłady rynku"} as const;
function label(e:LearningExample){return groups[e.kind];}
const time=(at:string)=>new Date(at).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
function Match({match,onSelect}:{match:LearningMatch|null;onSelect:(id:string)=>void}){
 return match?<small>{label(match.example)} · {match.similarity}/100: <button type="button" className={styles.button} onClick={()=>onSelect(match.example.id)}>{match.example.title}</button></small>:null;
}
export default function TenderDecisionLearning({workspaceId,readPage,onSelect}:{workspaceId:string;readPage:(cursor:string|null,signal:AbortSignal)=>Promise<SemanticIndexPage>;onSelect:(id:string)=>void}){
 const [history,setHistory]=useState<LearningHistory|null>(null),[checked,setChecked]=useState<string[]>([]),[busy,setBusy]=useState<"history"|"rank"|null>(null),[error,setError]=useState(""),[coverage,setCoverage]=useState<SemanticCoverage|null>(null),[showAll,setShowAll]=useState(false),[progress,setProgress]=useState({done:0,total:0});
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 function cancel(){controller.current?.abort();controller.current=null;setBusy(null);}
 async function load(){
  cancel();const ctrl=new AbortController();controller.current=ctrl;setBusy("history");setError("");setHistory(null);setCoverage(null);
  try{
   const r=await fetch("/api/company/tenders/decision-learning?workspaceId="+encodeURIComponent(workspaceId),{signal:ctrl.signal,cache:"no-store"});
   const b=await r.json();if(!r.ok||!b.history||!Array.isArray(b.history.examples)||b.history.examples.length>LEARNING_EXAMPLE_LIMIT*3||!b.history.examples.every((x:LearningExample)=>typeof x.key==="string"&&typeof x.id==="string"&&typeof x.title==="string"&&Object.hasOwn(groups,x.kind)))throw Error(b.error??"Nieprawidłowa historia.");
   if(!ctrl.signal.aborted){const h=b.history as LearningHistory;setHistory(h);setChecked(h.examples.filter(e=>e.kind!=="award").map(e=>e.key));}
  }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");}
  finally{if(controller.current===ctrl){controller.current=null;setBusy(null);}}
 }
 async function calculate(){
  if(!history||!checked.length||busy)return;
  const ctrl=new AbortController();controller.current=ctrl;setBusy("rank");setError("");setCoverage(null);setShowAll(false);setProgress({done:0,total:0});
  const timer=setTimeout(()=>{if(controller.current===ctrl){ctrl.abort();controller.current=null;setBusy(null);setError("Przekroczono czas odczytu. Spróbuj ponownie.");}},45000);
  try{
   const data=await collectSemanticCandidates(readPage,ctrl.signal,(done,total)=>{if(!ctrl.signal.aborted)setProgress({done,total});});
   if(!ctrl.signal.aborted)setCoverage(data);
  }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:"Błąd porównania.");}
  finally{clearTimeout(timer);if(controller.current===ctrl){controller.current=null;setBusy(null);}}
 }
 const examples=history?.examples.filter(e=>checked.includes(e.key))??[];
 const ranked=coverage?rankFromDecisions(coverage.cases,examples):[];
 const matching=ranked.filter(r=>r.matched);
 return <details className={styles.panel}><summary>Ranking z moich decyzji · ucz się na przykładach</summary><div className={styles.stack}>
 <p className={styles.muted}>Na żądanie porównuje tytuły nowych spraw z Twoimi zapisanymi decyzjami Bierz i Odrzuć. Ostatnie rzeczywiste przejście musi być zgodne z aktualnym etapem; porównywane są aktualne tytuły, nie historyczne wersje dokumentacji. Pomija neutralne i niepewne przypadki. Możesz dołączyć wybrane, zapisane rozstrzygnięcia rynku jako dodatkowe wzorce, nie jako własne wygrane. Uczenie oznacza aktualizację przykładów, nie trening modelu. Ranking na urządzeniu opiera się na podobieństwie słów i branż, bez przesyłania treści do modelu, bez zmiany statusów.</p>
 <div className={styles.actions}><button type="button" className={styles.primary} onClick={()=>void load()} disabled={!!busy}>{history?"Odśwież moje decyzje":"Wczytaj moje decyzje"}</button>{busy&&<button type="button" className={styles.button} onClick={cancel}>Anuluj</button>}</div>
 {error&&<p role="alert" className={styles.alert}>{error}</p>}
 {busy==="history"&&<p role="status">Odczytuję historię…</p>}
 {history&&<>
 <p className={styles.notice}>Próba: {history.decisionEvents} zdarzeń decyzji i {history.awardEvents} rozstrzygnięć · {time(history.asOf)}. {history.decisionTruncated?"Historia decyzji częściowa. ":""}{history.awardTruncated?"Historia wyników częściowa — wzorce rynku pominięto. ":""}Maks. {LEARNING_EXAMPLE_LIMIT} przykładów na grupę.</p>
 {Object.entries(groups).map(([kind,title])=>{const rows=history.examples.filter(r=>r.kind===kind);return <details key={kind}><summary>{title}: {rows.filter(r=>checked.includes(r.key)).length} wybranych / {history.totals[kind as LearningExample["kind"]]} znalezionych</summary>
 {!rows.length?<p>Brak potwierdzonych przykładów.</p>:<div className={styles.stack}><button type="button" className={styles.button} disabled={!!busy} onClick={()=>setChecked(prev=>rows.every(r=>prev.includes(r.key))?prev.filter(k=>!rows.some(r=>r.key===k)):[...new Set([...prev,...rows.map(r=>r.key)])])}>Zaznacz / odznacz grupę</button>{rows.map(e=><div key={e.key} className={styles.stack}><label className={styles.check}><input type="checkbox" checked={checked.includes(e.key)} disabled={!!busy} onChange={()=>setChecked(prev=>prev.includes(e.key)?prev.filter(k=>k!==e.key):[...prev,e.key])}/>{e.title} · {time(e.at)}</label><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onSelect(e.id)}>Otwórz przykład</button>{e.sourceUrl&&<a href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Zapisany dowód wyboru ↗</a>}</div></div>)}</div>}
 </details>;})}
 {!examples.length&&<p>Brak wybranych przykładów. Najpierw podejmij decyzje w rejestrze lub wybierz wzorzec z rozstrzygnięcia.</p>}
 <button type="button" className={styles.primary} disabled={!!busy||!examples.length} onClick={()=>void calculate()}>Porównaj nowe sprawy z bieżących filtrów (do 300)</button>
 {busy==="rank"&&<p role="status">Odczyt: {progress.done} / {Math.min(progress.total,300)} <progress value={progress.done} max={Math.max(1,Math.min(progress.total,300))}/></p>}
 </>}
 {coverage&&<div className={styles.stack}><p className={coverage.complete?styles.notice:styles.muted}>Porównano {coverage.cases.length} z {coverage.total} nowych spraw w filtrach listy. {coverage.complete?"Cały dopasowany zbiór w czasie odczytu.":"Podgląd częściowy; limit lub zmiana zbioru."} Dopasowane: {matching.length}. Wynik od −75 do +100 to wskaźnik podobieństwa, nie szansa wygranej.</p>
 {matching.length? <ol>{(showAll?matching:matching.slice(0,20)).map(row=><li key={row.id}><div className={styles.stack}><button type="button" className={styles.button} onClick={()=>onSelect(row.id)}>{row.title} · {row.score>0?"+":""}{row.score}</button><Match match={row.accepted} onSelect={onSelect}/><Match match={row.rejected} onSelect={onSelect}/><Match match={row.award} onSelect={onSelect}/></div></li>)}</ol>:<p>Brak wystarczającego podobieństwa. Nie oznacza braku potencjalnie interesujących robót.</p>}
 {matching.length>20&&<button type="button" className={styles.button} onClick={()=>setShowAll(v=>!v)}>{showAll?"Pokaż 20":"Pokaż wszystkie "+matching.length}</button>}<small>Sprawy bez dopasowania nadal pozostają na normalnej liście i mapie. Zmiana zaznaczenia przelicza ranking bez ponownego odczytu.</small></div>}
 </div></details>;
}
