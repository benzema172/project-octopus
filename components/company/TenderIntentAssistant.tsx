"use client";
import {useState,useEffect,useRef} from "react";
import {localIntent,TRADE_CONCEPTS,type TradeId,parseProviderConcepts} from "@/lib/tenders/intent-assistant";
import type {InferenceReceipt} from "@/lib/tenders/inference-budget";
import {TenderInferenceReceipt} from "./TenderInferenceReceipt";
import s from "./TenderLoop.module.css";
import TenderActivityMark from "./TenderActivityMark";

export default function TenderIntentAssistant({workspaceId,phrase,canWrite,onSelect}:{workspaceId:string;phrase:string;canWrite:boolean;onSelect:(term:string)=>void}){
 const local=localIntent(phrase);
 const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[remote,setRemote]=useState<{query:string;concepts:TradeId[];mode:"ai"|"local";receipt?:InferenceReceipt}|null>(null),[error,setError]=useState("");
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 const answer=remote?.query===phrase?remote:null, concepts=answer?.concepts??local.concepts;
 async function ask(){const query=phrase.trim();if(!query||!consent||busy||local.uncertain)return;setConsent(false);setBusy(true);setError("");const controller=new AbortController();request.current=controller;try{
 const response=await fetch("/api/company/tenders/intent-assistant",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,query,consent:true}),signal:controller.signal});
 const data=await response.json();if(!response.ok)throw Error(data.error??"Nie udało się zinterpretować zapytania.");
 const ids=parseProviderConcepts({concepts:data.concepts});if(ids===null||!["ai","local"].includes(data.mode))throw Error("Niepoprawna odpowiedź.");
 if(!controller.signal.aborted)setRemote({query:phrase,concepts:ids,mode:data.mode,receipt:data.receipt});
 }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Błąd.");}finally{if(!controller.signal.aborted)setBusy(false);}}
 return <details className={s.panel}><summary>Asystent intencji branżowej</summary><p className={s.muted}>Propozycje osobnych wyszukiwań; wybór zmienia frazę, lecz nie promień, lokalizację ani etap. Nie interpretuje wszystkich warunków tekstu (kwoty, miejsca, wykluczenia). Nie jest to dowód zakresu robót ani wyszukiwanie wektorowe.</p>
 {local.uncertain?<p>Wykryto możliwe wykluczenie. Nie proponujemy rozszerzeń, aby go nie pominąć.</p>:<><p>{answer?.mode==="ai"?"Propozycje AI (z zamkniętego słownika)":answer?"Gemini niedostępny lub wyłączony — lokalne reguły":"Lokalne reguły terminologiczne"}: {concepts.length===0?"brak pewnych propozycji":""}</p><div className={s.toolbar}>{concepts.map(id=><button type="button" className={s.button} key={id} onClick={()=>{setRemote(null);setConsent(false);onSelect(TRADE_CONCEPTS[id]);}}>Szukaj: {TRADE_CONCEPTS[id]}</button>)}</div></>}
 {canWrite&&<><label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy||local.uncertain||!phrase.trim()}/> Zezwalam jednorazowo na przekazanie samej frazy do skonfigurowanego Gemini, jeśli administrator go włączył (128 tokenów wyjścia, 6 s, jedna próba, koszt API nieustalony). Nie używaj poufnych danych.</label><button type="button" className={s.button} onClick={()=>void ask()} disabled={!consent||busy||!phrase.trim()||local.uncertain}>{busy?"Interpretuję…":"Zaproponuj branże przez AI"}</button>{busy&&<TenderActivityMark label="Interpretacja frazy" detail="Oczekiwanie na odpowiedź skonfigurowanego asystenta."/>}</>}
 {answer?.receipt&&<TenderInferenceReceipt receipt={answer.receipt}/>}
 {error&&<p role="alert">{error}</p>}</details>;
}
