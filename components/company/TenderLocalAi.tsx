"use client";
import {useEffect,useRef,useState} from 'react';
import {LOCAL_AI_TASKS,localAvailability,prepareLocalAi,runLocalAi,type LocalAiPart,type LocalAvailability} from '@/lib/tenders/local-ai';
import type {FreeAiTask} from '@/lib/tenders/free-ai';
import styles from './TenderLoop.module.css';
const labels:Record<LocalAiPart,string>={model:'Model językowy przeglądarki (EN)','pl-en':'Tłumaczenie polski → angielski','en-pl':'Tłumaczenie angielski → polski'};
const partList:LocalAiPart[]=['model','pl-en','en-pl'];
const stateLabels:Record<LocalAvailability,string>={available:'Gotowy',downloadable:'Możliwy do pobrania',downloading:'Pobieranie w toku',unavailable:'Niedostępny'};
const tasks:Record<FreeAiTask,string>={search:'Frazy wyszukiwania',scope:'Zakres robót',formal:'Warunki formalne',summary:'Podsumowanie i ryzyka',questions:'Pytania',costs:'Brakujące koszty',change:'Porównanie zmian'};
export default function TenderLocalAi(){
 const [states,setStates]=useState<Partial<Record<LocalAiPart,LocalAvailability>>>({});const [busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState<number|null>(null),[language,setLanguage]=useState<'pl'|'en'>('pl'),[task,setTask]=useState<FreeAiTask>('summary'),[text,setText]=useState(''),[result,setResult]=useState<Awaited<ReturnType<typeof runLocalAi>>|null>(null);
 const ref=useRef<AbortController|null>(null),alive=useRef(false);useEffect(()=>{alive.current=true;return()=>{alive.current=false;ref.current?.abort();};},[]);
 async function inspect(){const values=await Promise.all(partList.map(async p=>[p,await localAvailability(p)] as const));if(alive.current)setStates(Object.fromEntries(values));}
 async function run(operation:(signal:AbortSignal)=>Promise<void>){if(ref.current)return;const ctrl=new AbortController();ref.current=ctrl;setBusy(true);setError('');setProgress(null);try{await operation(ctrl.signal);}catch(e){if(alive.current)setError(ctrl.signal.aborted?'Operacja anulowana.':e instanceof Error?e.message:'Błąd lokalnego modelu.');}finally{if(ref.current===ctrl)ref.current=null;if(alive.current){setBusy(false);setProgress(null);}}}
 const ready=states.model==='available'&&(language==='en'||states['pl-en']==='available'&&states['en-pl']==='available');
 return <details className={styles.panel}><summary>AI lokalne · bez klucza API i chmury</summary><div className={styles.stack}>
 <p className={styles.muted}>W kompatybilnej przeglądarce desktopowej (np. Chrome z lokalnym Gemini Nano) obliczenia są wykonywane na Twoim urządzeniu. Brak wysyłania tekstu do Octopusa lub zewnętrznego API, bez zapisu, bez pobierania modeli w tle. Pierwsze pobranie może zajmować kilka GB. Wersja angielska działa bez tłumaczy; polska używa lokalnego tłumaczenia tam i z powrotem, więc sprawdź terminy i liczby w oryginale. Wymaga zgodnego sprzętu i wolnego miejsca. <a href="https://developer.chrome.com/docs/ai/prompt-api" target="_blank" rel="noreferrer">Wymagania Chrome</a>.</p>
 <p><a href="/tender-ollama-v1/index.html" target="_blank" rel="noreferrer">Otwórz laboratorium lokalnych modeli Ollama (Qwen, Gemma, Mistral, Llama i inne zainstalowane modele)</a>.</p>
 <button className={styles.button} type="button" disabled={busy} onClick={()=>void run(async()=>{await inspect();})}>Sprawdź gotowość urządzenia</button>
 {partList.map(p=><div key={p} className={styles.listItem}><strong>{labels[p]}</strong> · {states[p]?stateLabels[states[p]!]:"Nie sprawdzono"} {(states[p]==='downloadable'||states[p]==='downloading')&&<button type="button" className={styles.button} disabled={busy} onClick={()=>{void run(async signal=>{await prepareLocalAi(p,signal,n=>{if(alive.current)setProgress(n);});await inspect();});}}>Przygotuj model (pobranie)</button>}</div>)}
 {progress!==null&&<p role="status">Pobieranie: {progress}% <progress value={progress} max={100}/></p>}
 <label>Język fragmentu<select disabled={busy} value={language} onChange={e=>{setLanguage(e.currentTarget.value as 'pl'|'en');setResult(null);}}><option value="pl">Polski (z lokalnymi tłumaczami)</option><option value="en">Angielski</option></select></label>
 <label>Zadanie<select disabled={busy} value={task} onChange={e=>{setTask(e.currentTarget.value as FreeAiTask);setResult(null);}}>{Object.keys(LOCAL_AI_TASKS).map(t=><option key={t} value={t}>{tasks[t as FreeAiTask]}</option>)}</select></label>
 <label>Fragment do lokalnej analizy<textarea rows={6} disabled={busy} value={text} maxLength={5000} onChange={e=>{setText(e.currentTarget.value);setResult(null);}}/></label><small>{text.length}/5000</small>
 <button type="button" className={styles.primary} disabled={!ready||busy||text.trim().length<15} onClick={()=>{setResult(null);void run(async signal=>{const timer=window.setTimeout(()=>ref.current?.abort(),90_000);try{const r=await runLocalAi(text,task,language,signal);if(alive.current&&!signal.aborted)setResult(r);}finally{window.clearTimeout(timer);}});}}>Analizuj lokalnie</button>{busy&&<button type="button" onClick={()=>ref.current?.abort()}>Anuluj</button>}
 {error&&<p role="alert">{error}</p>}{result&&<section aria-label="Wynik lokalnej analizy"><b>Wynik lokalny · {result.translated?'tłumaczenie na polski':'angielski'}</b><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{result.answer}</p>{result.translated&&<details><summary>Oryginał odpowiedzi modelu po angielsku</summary><p style={{whiteSpace:'pre-wrap'}}>{result.english}</p></details>}<small>Wynik pomocniczy, nie zweryfikowany; nie zmienia kosztorysu. {result.truncated&&'Odpowiedź skrócona.'}</small></section>}
 </div></details>;
}
