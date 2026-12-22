"use client";
import {useEffect,useRef,useState} from "react";
import type {RateSuggestion} from "@/lib/tenders/rate-history";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderRateHistory({workspaceId,tenderId,label,unit,onSelect}:{workspaceId:string;tenderId:string;label:string;unit:string;onSelect:(rate:RateSuggestion)=>void}){
  const [rates,setRates]=useState<RateSuggestion[]|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const ready=label.trim().length>=3&&unit.trim().length>0;
  async function search(){
    if(!ready||loading)return;
    const controller=new AbortController();request.current?.abort();request.current=controller;setLoading(true);setError("");setRates(null);
    const q=new URLSearchParams({workspaceId,tenderId,label:label.trim(),unit:unit.trim(),format:"rate-history"});
    try{
      const response=await fetch("/api/company/tenders?"+q,{signal:controller.signal,cache:"no-store"});
      const data=await response.json();
      if(!response.ok||!Array.isArray(data.rates))throw new Error(data.error||"Nie udało się odczytać historii.");
      if(!controller.signal.aborted)setRates(data.rates);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");}
    finally{if(!controller.signal.aborted)setLoading(false);}
  }
  return <details className={s.editor}><summary>Historia własnych stawek</summary>
    <p className={base.muted}>Wyszukaj tylko dokładnie taki sam opis i jednostkę w maksymalnie 20 najnowszych rewizjach innych przetargów tej firmy. Wyniki to historyczne stawki, nie aktualne oferty.</p>
    <button type="button" className={base.button} disabled={!ready||loading} onClick={search}>{loading?"Szukam…":"Znajdź wcześniejsze stawki"}</button>
    {error&&<p role="alert" className={base.alert}>{error}</p>}
    {rates?.length===0&&<p>Nie znaleziono potwierdzonej ceny ze źródłem dla tej pozycji. Uzupełnij ręcznie.</p>}
    {rates?.map(rate=><div key={rate.tenderId+":"+rate.revision+":"+rate.rowId} className={s.scopeCheck}><strong>{rate.tenderTitle}</strong><p>Rewizja {rate.revision}, {new Date(rate.savedAt).toLocaleDateString("pl-PL")} · {rate.source}</p>
      <p>M: {money.format(rate.material)} · R: {rate.labor_hours} r-g/j.m. · S: {money.format(rate.equipment)} · transport: {money.format(rate.transport)} · odbiór: {money.format(rate.disposal)} · inne: {money.format(rate.other)}</p>
      <button type="button" className={base.button} onClick={()=>onSelect(rate)}>Wstaw stawki do sprawdzenia</button><small> Robocizna zostanie przeliczona wg obecnej stawki r-g.</small>
    </div>)}
  </details>;
}
