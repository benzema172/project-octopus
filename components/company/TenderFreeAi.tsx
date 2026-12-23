"use client";
import {useState} from "react";
import {FREE_AI_PROVIDER_NOTES,type FreeAiTask,type FreeModel} from "@/lib/tenders/free-ai";
import styles from "./TenderLoop.module.css";
import TenderOpenRouterKey from "./TenderOpenRouterKey";
import {parseAiKeywordCandidates} from "@/lib/tenders/ai-keywords";

type Reply={answer:string;requestedModel:string;returnedModel:string;costUsd:number;truncated?:boolean;costEvidence?:string};
const options:Record<FreeAiTask,string>={search:"Rozszerz frazy do wyszukiwania",scope:"Rozpoznaj zakres i branże",formal:"Wyciągnij warunki formalne",summary:"Streść fragment i ryzyka",questions:"Zaproponuj pytania do zamawiającego",costs:"Wychwyć możliwe brakujące koszty",change:"Porównaj dwa fragmenty po zmianie"};
export default function TenderFreeAi({workspaceId,onUseKeywords}:{workspaceId:string;onUseKeywords?:(terms:string[])=>void}){
  const [provider,setProvider]=useState<"openrouter"|"gemini">("openrouter");
  const [inventory,setInventory]=useState<{enabled:boolean;models:FreeModel[];checkedAt?:string;billingVerified?:boolean}|null>(null);
  const [model,setModel]=useState(""),[task,setTask]=useState<FreeAiTask>("search"),[text,setText]=useState(""),[publicOnly,setPublicOnly]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[result,setResult]=useState<Reply|null>(null);
  const [picked,setPicked]=useState<string[]>([]);
  const candidates=result&&task==="search"?parseAiKeywordCandidates(result.answer):[];
  const url="/api/company/tenders/free-ai?workspaceId="+encodeURIComponent(workspaceId)+"&provider="+provider;
  async function load(){
    setBusy(true);setError("");setInventory(null);setResult(null);setModel("");setPublicOnly(false);setPicked([]);
    try{const res=await fetch(url+"&catalog=1",{cache:"no-store"});const data=await res.json();if(!res.ok)throw new Error(data.error||"Brak katalogu");setInventory(data);setModel(data.models[0]?.id??"");}
    catch(e){setError(e instanceof Error?e.message:"Brak katalogu");}
    finally{setBusy(false);}
  }
  async function send(){
    setBusy(true);setError("");setResult(null);setPicked([]);
    try{const res=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({model,task,fragment:text,publicOnly})});const data=await res.json();if(!res.ok)throw new Error(data.error||"Brak wyniku");setResult(data);}
    catch(e){setError(e instanceof Error?e.message:"Brak wyniku");}
    finally{setBusy(false);setPublicOnly(false);}
  }
  return <details className={styles.panel}><summary>AI 3.0 · Laboratorium darmowych modeli</summary><div className={styles.stack}>
    <p className={styles.muted}>Tryb ręczny, wyłącznie publiczne dane. Bez automatycznego wysyłania dokumentów firmy, kosztorysów, ofert, danych klientów czy danych osobowych. Zewnętrzni dostawcy mogą przechowywać dane. Wyniki AI to podpowiedzi, nie oficjalne ustalenia.</p>
    <ul>{FREE_AI_PROVIDER_NOTES.map(p=><li key={p.name}><b>{p.name}</b> · {p.text} <a href={p.url} target="_blank" rel="noreferrer">Zasady dostawcy</a></li>)}</ul>
    <label>Dostawca <select disabled={busy} value={provider} onChange={e=>{setProvider(e.target.value as "openrouter"|"gemini");setInventory(null);setResult(null);setModel("");setPublicOnly(false);setPicked([]);setError("");}}><option value="openrouter">OpenRouter · :free</option><option value="gemini">Google Gemini · projekt bez rozliczeń</option></select></label>
    {provider==="openrouter"&&<TenderOpenRouterKey workspaceId={workspaceId} disabled={busy} onChange={()=>{setInventory(null);setResult(null);setModel("");setPublicOnly(false);setPicked([]);}}/>}
    <button type="button" className={styles.button} disabled={busy} onClick={()=>void load()}>{busy?"Operacja w toku…":"Sprawdź aktualny katalog darmowych modeli"}</button>
    {inventory&&!inventory.enabled&&<p role="status">{provider==="gemini"?"Google wyłączone: wymaga osobnego projektu bez konta rozliczeniowego, dedykowanego klucza i osobnego weryfikatora Google Cloud tylko do odczytu. Nie korzystamy z klucza Octopusa.":"Połącz i zweryfikuj dedykowany klucz OpenRouter w panelu powyżej, a następnie odśwież katalog."} Nie ma połączenia z modelem i nie ma automatycznego fallbacku.</p>}
    {inventory&&<>
      <p role="status">{inventory.models.length} {provider==="gemini"?"dopuszczonych modeli Gemini; bezpłatny projekt jest potwierdzany przed zapytaniem, a Google egzekwuje dostępny limit.":"aktualnych modeli i routerów z ceną katalogową 0 USD. Dostępność i limity zmieniają się. Przed każdym zapytaniem serwer sprawdza cennik ponownie."} {inventory.checkedAt&&`Sprawdzono: ${new Date(inventory.checkedAt).toLocaleString("pl-PL")}.`}</p>
      <label>Model<select value={model} disabled={busy} onChange={e=>{setModel(e.target.value);setResult(null);setPublicOnly(false);setPicked([]);}}>{inventory.models.map(m=><option key={m.id} value={m.id}>{m.id==="openrouter/free"?"Automatyczny dobór bezpłatnego modelu":m.name} · {(m.context/1000).toFixed(0)}k kontekstu{m.vision?" · obsługa obrazu (tu tylko tekst)":""}{m.openWeight?" · otwarte wagi":""}</option>)}</select></label>
      {inventory.enabled&&<>
      <label>Zadanie<select value={task} disabled={busy} onChange={e=>{setTask(e.target.value as FreeAiTask);setResult(null);setPublicOnly(false);setPicked([]);}}>{Object.entries(options).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
      <label>Fragment publicznego ogłoszenia lub ogólne hasła (15–5000 znaków)<textarea value={text} disabled={busy} maxLength={5000} rows={6} onChange={e=>{setText(e.target.value);setPublicOnly(false);setResult(null);}}/></label><small>{text.length}/5000</small>
      <label><input type="checkbox" checked={publicOnly} disabled={busy} onChange={e=>setPublicOnly(e.target.checked)}/> Potwierdzam, że tekst jest publiczny, bez danych osobowych i prywatnych danych firmy; zgadzam się na wysłanie tego tekstu do wybranego modelu.</label>
      <button type="button" className={styles.primary} disabled={busy||!model||text.trim().length<15||!publicOnly} onClick={()=>void send()}>Uruchom jedno zapytanie (0 USD)</button>
      </>}
    </>}
    {error&&<p className={styles.alert} role="alert">{error}</p>}
    {result&&<section aria-label="Wynik darmowej analizy"><b>Podpowiedź AI · {result.returnedModel} · {result.costUsd} USD · {result.costEvidence==="billing-disabled-project"?"wg weryfikacji projektu bez rozliczeń, nie indywidualnego rachunku":"według odpowiedzi dostawcy"}</b><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{result.answer}</p><small>Sprawdź dane w oryginalnym ogłoszeniu. Wynik nie zapisuje się do wyceny ani nie modyfikuje listy przetargów.{result.truncated?" Uwaga: wynik skrócony przez limit odpowiedzi.":""}</small>{onUseKeywords&&candidates.length>0&&<fieldset><legend>Propozycje słów kluczowych do profilu</legend><p className={styles.muted}>Zaznacz tylko terminy pasujące do Twojej działalności. Zostaną dopisane do szkicu, nie do zapisanego skanera.</p>{candidates.map(term=><label key={term} className={styles.check}><input type="checkbox" checked={picked.includes(term)} onChange={event=>{const checked=event.currentTarget.checked;setPicked(old=>checked?[...old,term]:old.filter(x=>x!==term));}}/>{term}</label>)}<button type="button" className={styles.button} disabled={!picked.length} onClick={()=>{onUseKeywords(picked.filter(x=>candidates.includes(x)));setPicked([]);}}>Dopisz zaznaczone frazy do szkicu profilu</button></fieldset>}</section>}
  </div></details>;
}
