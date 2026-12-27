"use client";
import {useMemo,useState} from "react";
import {addConfirmedToFull,exportConfirmedBaseSummary,reviewEstimateCompletion} from "@/lib/tenders/estimate-completion";
import type {EstimateInput} from "@/lib/tenders/estimates";
import TenderRenderPager from "./TenderRenderPager";
import {ESTIMATE_PAGE_SIZE,renderPage} from "@/lib/tenders/render-window";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
const labels={boq:"Przedmiar",design:"Projekt",full:"FULL"};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
type Props={input:EstimateInput;dirty:boolean;editable:boolean;onChange:(input:EstimateInput)=>void;onEdit:(id:string)=>void};
export default function TenderEstimateCompletion({input,dirty,editable,onChange,onEdit}:Props){
  const review=useMemo(()=>reviewEstimateCompletion(input),[input]);
  const [opened,setOpened]=useState(false),[candidatePage,setCandidatePage]=useState(0),[problemPage,setProblemPage]=useState(0);
  const candidates=useMemo(()=>renderPage(review.candidates,candidatePage,ESTIMATE_PAGE_SIZE),[review.candidates,candidatePage]);
  const problems=useMemo(()=>renderPage(review.problems,problemPage,ESTIMATE_PAGE_SIZE),[review.problems,problemPage]);
  function download(){
    const csv=exportConfirmedBaseSummary(input);
    if(!csv||dirty)return;
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="TenderLoop-3-koszty-bezposrednie.csv";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <details className={s.editor} onToggle={e=>{if(e.currentTarget.open)setOpened(true);}}><summary><strong>Kontrola trzech wycen · {review.ready?(dirty?"spójne dane robocze, zapisz rewizję":"spójne dane do porównania"):review.problems.length+" uwag do rozstrzygnięcia"}</strong></summary>{opened&&<>
    <p className={base.muted}>Porównanie tylko kosztów bezpośrednich netto, bez narzutu i zysku. Kontrola danych nie zastępuje czytania pełnej dokumentacji ani sprawdzenia obmiaru. Nie zmienia statusu przetargu.</p>
    <div className={s.grid}>{review.net.map(v=><div key={v.variant} className={s.costTile}><small>{labels[v.variant]}</small><strong>{review.ready&&v.direct!==null?money.format(v.direct):"Do kontroli"}</strong><small>{!review.ready&&"Podsumowanie wycenionych pozycji: "+money.format(v.pricedSubtotal)}</small></div>)}</div>
    {review.candidates.length>0&&<details><summary>Przenieś do FULL potwierdzone pozycje bez rozpoznanego powtórzenia ({review.candidates.length})</summary><p className={base.muted}>Podpowiedź nie dowodzi braku pokrywania się zakresu. Porównaj dokumenty; kliknięcie dopisuje tylko członkostwo tej samej pozycji i zeruje wcześniejsze rozstrzygnięcia kontroli zakresu.</p><TenderRenderPager label="Strony propozycji FULL" {...candidates} size={ESTIMATE_PAGE_SIZE} onPage={setCandidatePage}/>{candidates.items.map(r=><div key={r.id} className={base.toolbar}><span>{r.label} · {r.quantity} {r.unit} · {r.reference}</span>{editable&&<button type="button" className={base.button} onClick={()=>onChange(addConfirmedToFull(input,r.id))}>Uwzględnij w FULL</button>}</div>)}</details>}
    {!review.ready&&<details><summary>Lista blokad końcowego porównania</summary><TenderRenderPager label="Strony uwag do kosztorysu" {...problems} size={ESTIMATE_PAGE_SIZE} onPage={setProblemPage}/>{problems.items.map((p,i)=><div key={problems.start+i} className={base.toolbar}><span>{p.variant?labels[p.variant]+" · ":""}{p.message}</span>{editable&&p.rowId&&<button type="button" className={base.button} onClick={()=>onEdit(p.rowId!)}>Sprawdź pozycję</button>}</div>)}</details>}
    <button type="button" className={base.button} disabled={!review.ready||dirty||!input.revision} onClick={download}>Pobierz porównanie 3 kosztów netto (CSV)</button>
    <p className={base.muted}>Eksport dopiero po rozstrzygnięciu uwag i zapisaniu rewizji. Dotychczasowy eksport roboczy pozostaje dostępny.</p>
  </>}</details>;
}
