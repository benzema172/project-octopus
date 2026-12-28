"use client";
import {useEffect,useRef,useState} from "react";
import {FileSearch,LockKeyhole} from "lucide-react";
import {fetchSemanticAsset,validateSemanticRows,SEMANTIC_BYTES,SEMANTIC_PATH,SEMANTIC_MAX_ITEMS,SEMANTIC_MAX_QUERY,type SemanticRow} from "@/lib/tenders/local-semantic";
import {collectLocalDocumentPassages,rankLocalDocumentCitations,distinctLocalDocumentRows,LOCAL_DOCUMENT_PASSAGE_LIMIT,LOCAL_DOCUMENT_RESULT_LIMIT,type LocalDocumentSelection} from "@/lib/tenders/local-document-semantic";
import {currentChatDocuments,chatDocumentVersion,type ChatDocument} from "@/lib/tenders/document-chat";
import styles from "./TenderLoop.module.css";
import TenderLocalCrossCheck from "./TenderLocalCrossCheck";

type Status="idle"|"loading"|"ready"|"ranking";
type Scan={selection:LocalDocumentSelection;query:string;both:boolean;offset:number;rows:SemanticRow[];scopeLabel:string};
type Result=ReturnType<typeof rankLocalDocumentCitations>&{coverage:LocalDocumentSelection["coverage"];query:string;scopeLabel:string;both:boolean;selection:LocalDocumentSelection;rows:SemanticRow[]};
export default function TenderLocalDocumentSearch({documents,onDocument}:{documents:readonly ChatDocument[];onDocument:(id:string)=>void}){
 const [state,setState]=useState<Status>("idle"),[count,setCount]=useState(0),[question,setQuestion]=useState(""),[scope,setScope]=useState("all"),[progress,setProgress]=useState({done:0,total:0}),[result,setResult]=useState<Result|null>(null),[expanded,setExpanded]=useState(false),[error,setError]=useState(""),[both,setBoth]=useState(false);
 const alive=useRef(false),worker=useRef<Worker|null>(null),abort=useRef<AbortController|null>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),scan=useRef<Scan|null>(null);
 function clearTimer(){if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}}
 function release(){abort.current?.abort();abort.current=null;worker.current?.terminate();worker.current=null;scan.current=null;clearTimer();}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;abort.current?.abort();worker.current?.terminate();worker.current=null;scan.current=null;if(timer.current!==null)clearTimeout(timer.current);};},[]);
 function fail(message:string){release();if(alive.current){setError(message);setState("idle");setResult(null);}}
 function sendBatch(local:Worker,current:Scan){
   // No titles, case information, source URLs, user identifiers or document IDs leave the local component.
   const items=current.selection.passages.slice(current.offset,current.offset+SEMANTIC_MAX_ITEMS).map(item=>({id:item.id,text:item.quote}));
   local.postMessage({kind:"rank",query:current.query,items});
 }
 async function prepare(){
   if(state!=="idle")return;
   setState("loading");setError("");setCount(0);setResult(null);
   const ctrl=new AbortController();abort.current=ctrl;
   timer.current=setTimeout(()=>fail("Przekroczono czas przygotowania modelu."),120_000);
   let received=0;const onBytes=(n:number)=>{received+=n;if(alive.current&&!ctrl.signal.aborted)setCount(received);};
   try{
     const weights=await fetchSemanticAsset("model.safetensors",ctrl.signal,onBytes);
     const tokenizer=await fetchSemanticAsset("tokenizer.json",ctrl.signal,onBytes);
     if(!alive.current||ctrl.signal.aborted)return;
     const local=new Worker(SEMANTIC_PATH+"worker.mjs",{type:"module"});worker.current=local;
     local.onerror=()=>fail("Nie można uruchomić lokalnego modelu na tym urządzeniu.");
     local.onmessage=({data})=>{
       if(worker.current!==local||!alive.current)return;
       if(data?.kind==="ready"){clearTimer();abort.current=null;setState("ready");return;}
       if(data?.kind!=="result"||!scan.current){fail("Nie udało się wykonać lokalnej analizy.");return;}
       try{
         const current=scan.current,ids=new Set(current.selection.passages.slice(current.offset,current.offset+SEMANTIC_MAX_ITEMS).map(item=>item.id));
         current.rows.push(...validateSemanticRows(data.rows,ids));current.offset+=ids.size;
         setProgress({done:current.offset,total:current.selection.passages.length});
         if(current.offset<current.selection.passages.length)sendBatch(local,current);
         else {
           setResult({...rankLocalDocumentCitations(current.selection,current.rows),coverage:current.selection.coverage,query:current.query,scopeLabel:current.scopeLabel,both:current.both,selection:current.selection,rows:current.rows.slice().sort((a,b)=>b.score-a.score||Number(a.id)-Number(b.id))});
           scan.current=null;clearTimer();setState("ready");
         }
       }catch{fail("Model zwrócił nieprawidłowe dane.");}
     };
     local.postMessage({kind:"prepare",weights,tokenizer},[weights,tokenizer]);
   }catch(e){if(!ctrl.signal.aborted&&alive.current)fail(e instanceof Error?e.message:"Błąd przygotowania modelu.");}
 }
 function search(event:React.FormEvent){
   event.preventDefault();const local=worker.current;const query=question.trim();
   if(!local||state!=="ready"||query.length<3||query.length>SEMANTIC_MAX_QUERY)return;
   setError("");setResult(null);setExpanded(false);
   const selected=scope==="all"?null:options.find(d=>d.id===scope);
   if(scope!=="all"&&!selected){setError("Dokument nie znajduje się w bieżącym zestawie.");return;}
   const selection=collectLocalDocumentPassages(selected?[selected]:documents),scopeLabel=selected?selected.title+(chatDocumentVersion(selected)===null?"":" · v"+chatDocumentVersion(selected)):"Wszystkie aktualne zapisane wyciągi";
   if(!selection.passages.length){setResult({coverage:selection.coverage,query,scopeLabel,both,selection,rows:[],vectorCount:0,distinctCount:0,citations:[]});return;}
   scan.current={selection,query,both,offset:0,rows:[],scopeLabel};setState("ranking");setProgress({done:0,total:selection.passages.length});
   timer.current=setTimeout(()=>fail("Przekroczono czas lokalnego porównania."),60_000);
   sendBatch(local,scan.current);
 }
 const options=currentChatDocuments(documents).filter((d,i,all)=>all.findIndex(x=>x.id===d.id)===i);
 const hasText=options.some(d=>typeof d.content_excerpt==="string"&&d.content_excerpt.trim().length>0);
 return <section className={styles.documentSemanticPanel} aria-label="AI lokalne – dokumentacja przetargowa">
   <header className={styles.documentSemanticHeader}><div className={styles.documentSemanticIcon}><FileSearch size={20} aria-hidden="true"/></div><div><h3>AI lokalne · wyszukaj w dokumentacji</h3><p>Analiza znaczenia, nie tylko dopasowanie słów.</p></div><span className={styles.documentSemanticPrivacy}><LockKeyhole size={13} aria-hidden="true"/> Na urządzeniu</span></header>
   <p className={styles.muted}>Bezpłatny model PL/EN porównuje maks. {LOCAL_DOCUMENT_PASSAGE_LIMIT.toLocaleString("pl-PL")} fragmentów zapisanych wyciągów z tej sprawy. Pytanie i treść nie są wysyłane do serwera AI. Wynik to źródłowy cytat, a nie wygenerowana odpowiedź ani potwierdzenie spełniania wymogu. <a href="/tender-semantic-v1/NOTICE.txt" target="_blank" rel="noreferrer">Model i licencja</a>.</p>
   {!hasText?<p className={styles.notice}>Brak zapisanych wyciągów. Dodaj dokumenty lub wykonaj OCR, aby użyć wyszukiwania.</p>:<>
   {state==="idle"&&<button type="button" className={styles.primary} onClick={()=>void prepare()}>Przygotuj bezpłatny model (15 MB)</button>}
   {state==="loading"&&<p role="status">Przygotowanie: {Math.round(count/SEMANTIC_BYTES*100)}% <progress value={count} max={SEMANTIC_BYTES}/></p>}
   {state!=="idle"&&<button type="button" className={styles.button} onClick={()=>{release();setState("idle");setResult(null);setError("");setQuestion("");}}>Zwolnij model / anuluj</button>}
   {(state==="ready"||state==="ranking")&&<form className={styles.stack} onSubmit={search}>
     <label className={styles.field}>Zakres wyszukiwania<select value={scope} disabled={state==="ranking"} onChange={e=>{setScope(e.target.value);setResult(null);setBoth(false);}}><option value="all">Wszystkie aktualne zapisane wyciągi</option>{options.map(d=><option key={d.id} value={d.id} disabled={!d.content_excerpt?.trim()}>{d.title}{chatDocumentVersion(d)===null?" · wersja nieustalona":" · v"+chatDocumentVersion(d)}{!d.content_excerpt?.trim()?" · brak tekstu":""}</option>)}</select></label>
     <label className={styles.field}>Pytanie do dokumentacji<textarea placeholder="np. Jakie doświadczenie i referencje musi mieć wykonawca?" value={question} maxLength={SEMANTIC_MAX_QUERY} disabled={state==="ranking"} onChange={e=>{setQuestion(e.target.value);setResult(null);setBoth(false);}}/></label>
     <label className={styles.check}><input type="checkbox" checked={both} disabled={state==="ranking"} onChange={e=>setBoth(e.currentTarget.checked)}/> Porównaj automatycznie także modelem Shimmer (+34 MB)</label><button type="submit" className={styles.primary} disabled={state==="ranking"||question.trim().length<3}>{state==="ranking"?"Porównuję lokalnie…":"Znajdź powiązane fragmenty"}</button>
   </form>}
   {state==="ranking"&&<p role="status">Porównano: {progress.done} / {progress.total} <progress value={progress.done} max={Math.max(1,progress.total)}/></p>}
   </>}
   {error&&<p role="alert" className={styles.notice}>{error}</p>}
   {result&&<div className={styles.documentSemanticResults} aria-live="polite">
     <h4>Wyniki: {result.query}</h4><p className={styles.muted}>Zakres: {result.scopeLabel}</p>
     <div className={styles.documentSemanticMetrics}>
       <div><small>Wyciągi z fragmentami</small><strong>{result.coverage.representedDocuments}/{result.coverage.currentRecords}</strong></div>
       <div><small>Porównane fragmenty</small><strong>{result.coverage.selectedPassages}/{result.coverage.totalPassages}</strong></div>
       <div><small>Rozpoznane wektory</small><strong>{result.vectorCount}</strong></div>
     </div>
     <p className={styles.muted}>Tylko aktualne zapisane wersje według tytułu; niepełne pliki i brak stron nie są uzupełniane domysłami. {result.coverage.documentLimitReached?"Limit odczytu dokumentów mógł ograniczyć zakres. ":""}{result.coverage.truncated?"Skrócone wyciągi: "+result.coverage.truncated+". ":""}{result.coverage.passageLimitReached?"Przekroczono limit fragmentów; pokazano zakres częściowy. ":""}{result.coverage.duplicateRecords?"Powtarzające się identyfikatory pominięto. ":""}Brak wyniku nie oznacza braku warunku. {result.vectorCount>result.distinctCount?"Pominięto powtórzone cytaty: "+(result.vectorCount-result.distinctCount)+".":""}</p>
     {!result.citations.length&&<p>Brak rozpoznanych fragmentów. Uzupełnij dokumentację lub zmień pytanie.</p>}
     {result.citations.length>0&&<p className={styles.muted}>Podobieństwo od −1 do 1 jest orientacyjne, nie stanowi pewności odpowiedzi. Sprawdź treść źródła.</p>}
     {result.citations.slice(0,expanded?LOCAL_DOCUMENT_RESULT_LIMIT:6).map(c=><article key={c.id} className={styles.documentSemanticCitation}>
       <div><strong>{c.title}</strong><span>Podobieństwo {c.score.toFixed(3)}</span></div>
       <blockquote>{c.quote}</blockquote>
       <small>{c.version===null?"Wersja nieustalona":"Wersja "+c.version} · {c.pageLabel===undefined?"Strona nieustalona":"Strona "+c.pageLabel+" wg zapisanego wyciągu"} · znak {c.offset+1}</small>
       <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onDocument(c.documentId)}>Przejdź do zapisanego dokumentu</button>{c.sourceUrl&&<a className={styles.button} href={c.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz źródło ↗</a>}</div>
     </article>)}
     {result.citations.length>6&&<button type="button" className={styles.button} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?"Pokaż 6 najlepszych":"Pokaż wszystkie "+result.citations.length+" cytatów"}</button>}
     <TenderLocalCrossCheck query={result.query} items={result.selection.passages.map(p=>({id:p.id,text:p.quote}))} dense={distinctLocalDocumentRows(result.selection,result.rows)} autoStart={result.both} filterRows={rows=>distinctLocalDocumentRows(result.selection,rows)} onStart={()=>{release();setState("idle");setBoth(false);}} limit={12} renderCandidate={id=>{const c=result.selection.passages.find(p=>p.id===id);return c?<><strong>{c.title}</strong><blockquote>{c.quote}</blockquote><small>{c.version===null?"Wersja nieustalona":"Wersja "+c.version} · {c.pageLabel===undefined?"Strona nieustalona":"Strona "+c.pageLabel+" wg zapisanego wyciągu"} · znak {c.offset+1}</small><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onDocument(c.documentId)}>Przejdź do zapisanego dokumentu</button>{c.sourceUrl&&<a className={styles.button} href={c.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz źródło ↗</a>}</div></>:null;}}/>
   </div>}
 </section>;
}
