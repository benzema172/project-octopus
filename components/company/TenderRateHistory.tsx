"use client";
import {useEffect,useRef,useState} from "react";
import {directUnitCost,previousLaborCost,summarizeRates,RATE_HISTORY_LIMIT,RATE_RESULT_LIMIT,type RateSuggestion,type RateSpread} from "@/lib/tenders/rate-history";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
const hours=new Intl.NumberFormat("pl-PL",{maximumFractionDigits:4});
const key=(r:RateSuggestion)=>`${r.tenderId}:${r.revision}:${r.rowId}`;
function Spread({label,data,format=money.format,cost}:{label:string;data:RateSpread|null;format?:(n:number)=>string;cost?:string}){
  return <div className={s.costTile} data-cost={cost}><small>{label}</small>{data?<><strong>{format(data.median)}</strong><small>min. {format(data.min)} · maks. {format(data.max)}</small></>:<span>Brak danych</span>}</div>;
}
export default function TenderRateHistory({workspaceId,tenderId,label,unit,onSelect}:{workspaceId:string;tenderId:string;label:string;unit:string;onSelect:(rate:RateSuggestion)=>void}){
  const [rates,setRates]=useState<RateSuggestion[]|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const ready=label.trim().length>=3&&unit.trim().length>0;
  async function search(){
    if(!ready||loading)return;
    const controller=new AbortController();request.current?.abort();request.current=controller;setLoading(true);setError("");setRates(null);setSelected(null);
    const q=new URLSearchParams({workspaceId,tenderId,label:label.trim(),unit:unit.trim(),format:"rate-history"});
    try{
      const response=await fetch("/api/company/tenders?"+q,{signal:controller.signal,cache:"no-store"});
      const data=await response.json();
      if(!response.ok||!Array.isArray(data.rates))throw new Error(data.error||"Nie udało się odczytać historii.");
      if(!controller.signal.aborted)setRates(data.rates.slice(0,RATE_RESULT_LIMIT));
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");}
    finally{if(!controller.signal.aborted)setLoading(false);}
  }
  const summary=rates?.length?summarizeRates(rates):null;
  return <details className={s.editor}><summary>Historia własnych stawek</summary>
    <p className={base.muted}>Dokładny opis i jednostka (równoważne oznaczenia m²/m2 i m³/m3) w maksymalnie {RATE_HISTORY_LIMIT} najnowszych rewizjach innych przetargów tej firmy. Najwyżej {RATE_RESULT_LIMIT} potwierdzonych pozycji. To zapisane ceny kosztorysowe, nie zweryfikowane zakupy, faktury ani aktualne ceny rynkowe.</p>
    <button type="button" className={base.button} disabled={!ready||loading} onClick={search}>{loading?"Szukam…":"Znajdź wcześniejsze stawki"}</button>
    {error&&<p role="alert" className={base.alert}>{error}</p>}
    {rates?.length===0&&<p>Nie znaleziono potwierdzonej ceny ze źródłem dla tej pozycji. Uzupełnij ręcznie.</p>}
    {summary&&<section aria-label="Porównanie stawek z historii" className={s.editor}><h3>Porównanie historyczne · {summary.samples} pozycji z {summary.tenders} postępowań</h3>
      <small>Mediana (wartość środkowa), zakres minimum–maksimum; koszt bezpośredni za jednostkę, bez narzutów. Robocizna według stawki r-g właściwej danej rewizji. {summary.samples===1?"Tylko jedna próbka, brak porównania.":"Próbka nie jest pełną bazą cen ani rekomendacją."}{summary.samples===RATE_RESULT_LIMIT?" Osiągnięto limit wyświetlanych pozycji.":""}</small>
      <div className={s.grid}>
        <Spread label="Koszt bezpośredni/j.m." data={summary.components.direct}/><Spread label="Materiały/j.m." cost="material" data={summary.components.material}/><Spread label="Robocizna/j.m." cost="labor" data={summary.components.labor}/><Spread label="Nakład robocizny (r-g/j.m.)" format={hours.format} cost="labor" data={summary.components.labor_hours}/><Spread label="Sprzęt/j.m." cost="equipment" data={summary.components.equipment}/><Spread label="Transport/j.m." cost="transport" data={summary.components.transport}/><Spread label="Odbiór/utylizacja/j.m." cost="disposal" data={summary.components.disposal}/><Spread label="Pozostałe/j.m." data={summary.components.other}/>
      </div></section>}
    {rates?.map(rate=><div key={key(rate)} className={s.scopeCheck}><strong>{rate.tenderTitle??"Inny kosztorys firmy"}</strong><p>Rewizja {rate.revision}, {new Date(rate.savedAt).toLocaleDateString("pl-PL")} · Źródło ceny: {rate.source}</p>
      {(rate.documentReference||rate.documentRevision)&&<p>Odwołanie: {[rate.documentReference,rate.documentRevision].filter(Boolean).join(" · ")}</p>}
      <p><strong>{money.format(directUnitCost(rate))}/j.m.</strong> · M: {money.format(rate.material)} · R: {hours.format(rate.labor_hours)} r-g/j.m. × {money.format(rate.previousLaborRate)} = {money.format(previousLaborCost(rate))} · S: {money.format(rate.equipment)} · transport: {money.format(rate.transport)} · odbiór: {money.format(rate.disposal)} · inne: {money.format(rate.other)}</p>
      <button type="button" className={base.button} onClick={()=>setSelected(selected===key(rate)?null:key(rate))} aria-pressed={selected===key(rate)}>Wybierz próbkę do sprawdzenia</button>{selected===key(rate)&&<div><p>Uzupełnisz koszty w bieżącym formularzu; robocizna zostanie przeliczona wg obecnej stawki r-g. Zapis nadal wymaga potwierdzenia kosztów. Ilość, opis i jednostka bez zmian.</p><button type="button" className={base.button} onClick={()=>{onSelect(rate);setSelected(null);}}>Potwierdzam, wstaw stawki robocze</button> <button type="button" className={base.button} onClick={()=>setSelected(null)}>Anuluj</button></div>}
    </div>)}
  </details>;
}
