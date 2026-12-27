"use client";
import {useEffect,useRef,useState} from "react";
import type {DocumentCitation,searchDocumentExcerpts} from "@/lib/tenders/document-chat";
import type {InferenceReceipt} from "@/lib/tenders/inference-budget";
import {TenderInferenceReceipt} from "./TenderInferenceReceipt";
import styles from "./TenderLoop.module.css";
import TenderActivityMark from "./TenderActivityMark";

type Reply=ReturnType<typeof searchDocumentExcerpts>&{mode:"search"|"ai-evidence";available:boolean;aiUnavailable?:boolean;receipt?:InferenceReceipt};
type Turn={question:string;reply:Reply};
export default function TenderDocumentChat({workspaceId,tenderId,canWrite}:{workspaceId:string;tenderId:string;canWrite:boolean}){
  const [question,setQuestion]=useState(""),[useAi,setUseAi]=useState(false),[turns,setTurns]=useState<Turn[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const ask=async()=>{
    if(!question.trim()||busy)return;
    const asked=question.trim(),controller=new AbortController();request.current=controller;setBusy(true);setError("");setUseAi(false);
    try{
      const response=await fetch("/api/company/tenders/document-chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,tenderId,question:asked,useAi:canWrite&&useAi}),signal:controller.signal});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error??"Nie udało się przeszukać dokumentacji.");
      if(!Array.isArray(data.citations)||!data.coverage)throw new Error("Nieprawidłowa odpowiedź.");
      if(!controller.signal.aborted){setTurns(previous=>[...previous,{question:asked,reply:data as Reply}].slice(-5));setQuestion("");setUseAi(false);}
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");}
    finally{if(!controller.signal.aborted)setBusy(false);}
  };
  return <section className={styles.panel} aria-label="Pytania do dokumentacji">
    <h3>Pytania do dokumentacji</h3>
    <p className={styles.muted}>Odczyt zapisanych wyciągów, nie pełnych plików. Odpowiedź składa się wyłącznie z dosłownych cytatów. Brak cytatu nie oznacza braku wymagania. Numer strony pokazuję tylko, gdy zapisany wyciąg zawiera oznaczenie strony.</p>
    <form className={styles.stack} onSubmit={event=>{event.preventDefault();void ask();}}>
      <label>Pytanie (np. jaki jest okres gwarancji?)<textarea maxLength={500} required value={question} onChange={event=>setQuestion(event.target.value)} disabled={busy}/></label>
      {canWrite&&<label><input type="checkbox" checked={useAi} onChange={event=>setUseAi(event.target.checked)} disabled={busy}/> Jeżeli administrator włączył Gemini, zezwól na wysłanie pytania i dopasowanych cytatów w ramach tego zapytania (do 8 cytatów, 256 tokenów wyjścia, 6 s, jedna próba, koszt API nieustalony). Nie zaznaczaj dla poufnych danych.</label>}
      <div className={styles.actions}><button type="submit" className={styles.primary} disabled={busy||!question.trim()}>{busy?"Szukam źródeł…":"Zapytaj dokumenty"}</button>{busy&&<TenderActivityMark label="Szukam cytatów w dokumentacji" detail="Trwa bieżące zapytanie; liczba pozostałych cytatów nie jest znana."/>}
      {turns.length>0&&<button type="button" className={styles.button} disabled={busy} onClick={()=>setTurns([])}>Wyczyść rozmowę</button>}</div>
    </form>
    {error&&<p role="alert">{error}</p>}
    <div aria-live="polite" className={styles.stack}>{turns.map((turn,i)=><article className={styles.listItem} key={i}>
      <h4>{turn.question}</h4>
      <p className={styles.muted}>{turn.reply.mode==="ai-evidence"?"AI: wybrane dosłowne cytaty":"Wyniki wyszukiwania lokalnego (bez AI)"}{turn.reply.aiUnavailable?" · AI niedostępne, brak wysłania lub brak poprawnego wyniku.":""} · wyciągi: {turn.reply.coverage.readable}/{turn.reply.coverage.currentRecords}{turn.reply.coverage.limitReached?" · limit rekordów osiągnięty.":""}{turn.reply.coverage.truncated?" · część wyciągów skrócona.":""}</p>
      {turn.reply.receipt&&<TenderInferenceReceipt receipt={turn.reply.receipt}/>}
      {!turn.reply.citations.length&&<p>Nie znaleziono odpowiedniego cytatu w dostępnych fragmentach. Spróbuj innego pytania lub uzupełnij dokumentację.</p>}
      {turn.reply.citations.map((c:DocumentCitation)=><div className={styles.listItem} key={c.id}>
        <strong>{c.title}{c.version===null?" · wersja nieznana":` · wersja ${c.version}`}</strong>
        <blockquote>{c.quote}</blockquote>
        <small>Pozycja w zapisanym wyciągu: {c.offset+1} zn. · {c.pageLabel?`strona ${c.pageLabel} według zapisanego wyciągu`:"strona nieustalona"}.</small>{c.sourceUrl&&<p><a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz dokument źródłowy</a></p>}
      </div>)}
    </article>)}</div>
  </section>;
}
