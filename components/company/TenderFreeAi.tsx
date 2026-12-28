"use client";
import {useState,useRef,useEffect} from "react";
import {FREE_AI_PROVIDER_NOTES,type FreeAiTask as CloudTask,type FreeModel} from "@/lib/tenders/free-ai";
import styles from "./TenderLoop.module.css";
import TenderOpenRouterKey from "./TenderOpenRouterKey";
import {parseAiKeywordCandidates} from "@/lib/tenders/ai-keywords";

import {INFERENCE_PRESETS,inputSize,type InferencePreset,type InferenceReceipt,unknownUsage} from "@/lib/tenders/inference-budget";
import TenderAiCrosscheck from "./TenderAiCrosscheck";
import TenderActivityMark from "./TenderActivityMark";
import {TenderInferenceReceipt} from "./TenderInferenceReceipt";

type FreeAiTask=Exclude<CloudTask,'verify'>;
type Reply={answer:string;requestedModel:string;returnedModel:string;costUsd:number;truncated?:boolean;costEvidence?:string};
const options:Record<FreeAiTask,string>={search:"Rozszerz frazy do wyszukiwania",scope:"Rozpoznaj zakres i branże",formal:"Wyciągnij warunki formalne",summary:"Streść fragment i ryzyka",questions:"Zaproponuj pytania do zamawiającego",costs:"Wychwyć możliwe brakujące koszty",change:"Porównaj dwa fragmenty po zmianie"};
export default function TenderFreeAi({workspaceId,onUseKeywords}:{workspaceId:string;onUseKeywords?:(terms:string[])=>void}){
  const [provider,setProvider]=useState<"openrouter"|"gemini"|"cloudflare">("openrouter");
  const [inventory,setInventory]=useState<{enabled:boolean;models:FreeModel[];checkedAt?:string;billingVerified?:boolean}|null>(null);
  const [model,setModel]=useState(""),[task,setTask]=useState<FreeAiTask>("search"),[text,setText]=useState(""),[publicOnly,setPublicOnly]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[result,setResult]=useState<Reply|null>(null);
  const [operation,setOperation]=useState<"catalog"|"inference"|null>(null),[crossBusy,setCrossBusy]=useState(false);const blocked=busy||crossBusy;
  const [budget,setBudget]=useState<InferencePreset>("standard"),[receipts,setReceipts]=useState<InferenceReceipt[]>([]);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const limits=INFERENCE_PRESETS[budget];
  function log(receipt:InferenceReceipt){setReceipts(old=>[receipt,...old].slice(0,20));}
  function exportReceipts(){
    const href=URL.createObjectURL(new Blob([JSON.stringify(receipts,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=href;a.download="tenderloop-budzet-ai.json";a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
  }
  const [picked,setPicked]=useState<string[]>([]);
  const candidates=result&&task==="search"?parseAiKeywordCandidates(result.answer):[];
  const url="/api/company/tenders/free-ai?workspaceId="+encodeURIComponent(workspaceId)+"&provider="+provider;
  async function load(){
    if(controller.current||crossBusy)return;const ctrl=new AbortController();controller.current=ctrl;const timeout=setTimeout(()=>ctrl.abort("timeout"),30_000);
    setBusy(true);setOperation("catalog");setError("");setInventory(null);setResult(null);setModel("");setPublicOnly(false);setPicked([]);
    try{const res=await fetch(url+"&catalog=1",{cache:"no-store",signal:ctrl.signal});const data=await res.json();if(!res.ok)throw new Error(data.error||"Brak katalogu");setInventory(data);setModel(data.models[0]?.id??"");}
    catch(e){setError(ctrl.signal.aborted?"Odczyt katalogu przerwany; dostępność niepotwierdzona.":e instanceof Error?e.message:"Brak katalogu");}
    finally{clearTimeout(timeout);controller.current=null;setBusy(false);setOperation(null);}
  }
  async function send(){
    if(controller.current||crossBusy)return;
    const ctrl=new AbortController();controller.current=ctrl;
    const started=Date.now();
    const timeout=setTimeout(()=>ctrl.abort("timeout"),limits.ms+3000);
    let recorded=false;
    setBusy(true);setOperation("inference");setError("");setResult(null);setPicked([]);
    try{const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({model,task,fragment:text,publicOnly,budget}),signal:ctrl.signal});const data=await res.json();if(data.receipt){log(data.receipt);recorded=true;}if(!res.ok)throw new Error(data.error||"Brak wyniku");setResult(data);}
    catch(e){setError(ctrl.signal.aborted?"Zadanie przerwane; wynik i koszt dostawcy nieustalone. Brak ponowienia.":e instanceof Error?e.message:"Brak wyniku");
      if(!recorded)log({provider,model,task,preset:budget,...inputSize(text),fragments:1,pages:null,outputLimit:limits.output,timeLimitMs:limits.ms,elapsedMs:Date.now()-started,calls:null,callLimit:provider==="gemini"?8:provider==="cloudflare"?4:3,generationAttempts:null,status:"failed",reason:ctrl.signal.aborted?(ctrl.signal.reason==="timeout"?"timeout":"cancelled"):"unverified",costUsd:null,costEvidence:"unknown",usage:unknownUsage});}
    finally{clearTimeout(timeout);controller.current=null;setBusy(false);setOperation(null);setPublicOnly(false);}
  }
  return <details className={styles.panel}><summary>AI 3.0 · Laboratorium darmowych modeli</summary><div className={styles.stack}>
    <p className={styles.muted}>Tryb ręczny, wyłącznie publiczne dane. Bez automatycznego wysyłania dokumentów firmy, kosztorysów, ofert, danych klientów czy danych osobowych. Zewnętrzni dostawcy mogą przechowywać dane. Wyniki AI to podpowiedzi, nie oficjalne ustalenia.</p>
    <ul>{FREE_AI_PROVIDER_NOTES.map(p=><li key={p.name}><b>{p.name}</b> · {p.text} <a href={p.url} target="_blank" rel="noreferrer">Zasady dostawcy</a></li>)}</ul>
    <label>Dostawca <select disabled={blocked} value={provider} onChange={e=>{setProvider(e.target.value as "openrouter"|"gemini"|"cloudflare");setInventory(null);setResult(null);setModel("");setPublicOnly(false);setPicked([]);setError("");}}><option value="openrouter">OpenRouter · :free</option><option value="gemini">Google Gemini · projekt bez rozliczeń</option><option value="cloudflare">Cloudflare · Workers Free</option></select></label>
    {provider==="openrouter"&&<TenderOpenRouterKey workspaceId={workspaceId} disabled={blocked} onChange={()=>{setInventory(null);setResult(null);setModel("");setPublicOnly(false);setPicked([]);}}/>}
    <button type="button" className={styles.button} disabled={blocked} onClick={()=>void load()}>Sprawdź aktualny katalog darmowych modeli</button>{operation==="catalog"&&<TenderActivityMark label="Odczyt katalogu modeli" detail="Oczekiwanie na odpowiedź dostawcy; brak potwierdzonego procentu."/>}
    {inventory&&!inventory.enabled&&<p role="status">{provider==="gemini"?"Google wyłączone: wymaga osobnego projektu bez konta rozliczeniowego, dedykowanego klucza i osobnego weryfikatora Google Cloud tylko do odczytu. Nie korzystamy z klucza Octopusa.":provider==="cloudflare"?"Workers AI wyłączone: wymaga osobnego konta Free, tokenu AI i tokenu Billing Read.":"Połącz i zweryfikuj dedykowany klucz OpenRouter w panelu powyżej, a następnie odśwież katalog."} Nie ma połączenia z modelem i nie ma automatycznego fallbacku.</p>}
    {inventory&&<>
      <p role="status">{inventory.models.length} {provider==="gemini"?"dopuszczonych modeli Gemini; bezpłatny projekt jest potwierdzany przed zapytaniem, a Google egzekwuje dostępny limit.":provider==="cloudflare"?"dopuszczonych modeli Workers AI; konto i brak płatności są sprawdzane przed zapytaniem. Limit Free egzekwuje Cloudflare.":"aktualnych modeli i routerów z ceną katalogową 0 USD. Dostępność i limity zmieniają się. Przed każdym zapytaniem serwer sprawdza cennik ponownie."} {inventory.checkedAt&&`Sprawdzono: ${new Date(inventory.checkedAt).toLocaleString("pl-PL")}.`}</p>
      <label>Model<select value={model} disabled={blocked} onChange={e=>{setModel(e.target.value);setResult(null);setPublicOnly(false);setPicked([]);}}>{inventory.models.map(m=><option key={m.id} value={m.id}>{m.id==="openrouter/free"?"Automatyczny dobór bezpłatnego modelu":m.name} · {(m.context/1000).toFixed(0)}k kontekstu{m.vision?" · obsługa obrazu (tu tylko tekst)":""}{m.openWeight?" · otwarte wagi":""}</option>)}</select></label>
      {inventory.enabled&&<>
      <label>Zadanie<select value={task} disabled={blocked} onChange={e=>{setTask(e.target.value as FreeAiTask);setResult(null);setPublicOnly(false);setPicked([]);}}>{Object.entries(options).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      <label>Budżet zadania<select disabled={blocked} value={budget} onChange={e=>{setBudget(e.target.value as InferencePreset);setPublicOnly(false);setResult(null);}}><option value="short">Krótki · 2000 znaków · 250 tokenów · 30 s</option><option value="standard">Standard · 5000 znaków · 650 tokenów · 65 s</option></select></label>
      <p className={styles.muted}>Jedna próba generacji, maks. {provider==="gemini"?8:provider==="cloudflare"?4:3} wywołania łącznie z weryfikacją. Strony nieustalone: analizujemy tylko wklejony fragment. Limit wejścia także {limits.bytes} B; szacunek wielkości fragmentu: {inputSize(text).estimatedInputTokens} tokenów (1 B ≈ 1 token; to nie pomiar).</p>
      <label>Fragment publicznego ogłoszenia lub ogólne hasła (15–5000 znaków)<textarea value={text} disabled={blocked} maxLength={limits.chars} rows={6} onChange={e=>{setText(e.target.value);setPublicOnly(false);setResult(null);}}/></label><small>{text.length}/{limits.chars}</small>
      <label><input type="checkbox" checked={publicOnly} disabled={blocked} onChange={e=>setPublicOnly(e.target.checked)}/> Potwierdzam, że tekst jest publiczny, bez danych osobowych i prywatnych danych firmy; zgadzam się na wysłanie tego tekstu do wybranego modelu.</label>
      <button type="button" className={styles.primary} disabled={blocked||!model||text.trim().length<15||text.length>limits.chars||inputSize(text).inputBytes>limits.bytes||!publicOnly} onClick={()=>void send()}>Uruchom jedno zapytanie (0 USD)</button>{operation==="inference"&&<TenderActivityMark label="Analiza wybranego modelu" detail="Oczekiwanie na zweryfikowaną odpowiedź."/>}{operation==="inference"&&<button type="button" className={styles.button} onClick={()=>controller.current?.abort("cancelled")}>Anuluj zadanie</button>}
      </>}
    </>}
    <TenderAiCrosscheck workspaceId={workspaceId} disabled={busy} onReceipt={log} onBusyChange={setCrossBusy}/>
    {receipts.length>0&&<details><summary>Rozliczenia bieżącej sesji ({receipts.length}/20)</summary>{receipts.map((receipt,i)=><TenderInferenceReceipt key={i} receipt={receipt}/>)}<button type="button" className={styles.button} onClick={()=>setReceipts([])}>Wyczyść rejestr sesji</button><button type="button" className={styles.button} onClick={exportReceipts}>Eksport JSON (same metadane)</button></details>}
    {error&&<p className={styles.alert} role="alert">{error}</p>}
    {result&&<section aria-label="Wynik darmowej analizy"><b>Podpowiedź AI · {result.returnedModel} · {result.costUsd} USD · {result.costEvidence==="billing-disabled-project"?"wg weryfikacji projektu bez rozliczeń, nie indywidualnego rachunku":result.costEvidence==="cloudflare-free-account"?"wg weryfikacji konta Workers Free, nie indywidualnego rachunku":"według odpowiedzi dostawcy"}</b><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{result.answer}</p><small>Sprawdź dane w oryginalnym ogłoszeniu. Wynik nie zapisuje się do wyceny ani nie modyfikuje listy przetargów.{result.truncated?" Uwaga: wynik skrócony przez limit odpowiedzi.":""}</small>{onUseKeywords&&candidates.length>0&&<fieldset><legend>Propozycje słów kluczowych do profilu</legend><p className={styles.muted}>Zaznacz tylko terminy pasujące do Twojej działalności. Zostaną dopisane do szkicu, nie do zapisanego skanera.</p>{candidates.map(term=><label key={term} className={styles.check}><input type="checkbox" checked={picked.includes(term)} onChange={event=>{const checked=event.currentTarget.checked;setPicked(old=>checked?[...old,term]:old.filter(x=>x!==term));}}/>{term}</label>)}<button type="button" className={styles.button} disabled={!picked.length} onClick={()=>{onUseKeywords(picked.filter(x=>candidates.includes(x)));setPicked([]);}}>Dopisz zaznaczone frazy do szkicu profilu</button></fieldset>}</section>}
  </div></details>;
}
