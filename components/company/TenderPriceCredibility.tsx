"use client";
import {useMemo,useState} from "react";
import {reviewPriceCredibility,type PriceBasis} from "@/lib/tenders/price-credibility";
import type {EstimateRow,EstimateLine} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import {estimateRowAnchor} from "./TenderMissingCostReview";
const labels:Record<PriceBasis,string>={missing:"Brak źródła",historical:"Kalkulacja historyczna",estimate:"Stawka szacunkowa / rezerwa",supplier_declared:"Zadeklarowana oferta lub faktura",other:"Nieustalony typ podstawy"};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderPriceCredibility({rows,priced,disabled}:{rows:readonly EstimateRow[];priced:readonly EstimateLine[];disabled:boolean}){
 const [active,setActive]=useState(false),result=useMemo(()=>active?reviewPriceCredibility(rows,priced):null,[active,rows,priced]);
 return <details className={s.scopeCheck} aria-label="Wiarygodność podstaw cen" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setActive(true);}}>
  <summary><strong>Wiarygodność podstaw cen</strong>{result&&` · ${result.uncertainCount} pozycji do sprawdzenia`}</summary>
  <p className={base.muted}>Klasyfikacja zapisanych opisów źródła ceny. Nawet wskazanie oferty lub faktury nie jest niezależnym potwierdzeniem jej treści; data w opisie może być datą dokumentu, nie ważności ceny.</p>
  {result&&<div className={base.stack}>
   <small>{result.pricedRows}/{result.totalRows} poprawnie wycenionych pozycji FULL. {result.partial?"Niepełny zakres danych.":""} Kwoty to wyceniona część kosztu bezpośredniego netto, bez narzutu i zysku.</small>
   <ul aria-label="Podsumowanie podstaw cen">{result.groups.filter(g=>g.count>0).map(g=><li key={g.basis}><strong>{labels[g.basis]}</strong> · {g.count} poz. · {money.format(g.net)}{g.pending>0?` · ${g.pending} bez poprawnej ceny`:""}{g.undated>0?` · ${g.undated} bez ustalonej daty`:""}{g.old>0?` · ${g.old} z datą starszą niż 90 dni`:""}</li>)}</ul>
   <details className={s.scopeCheck}><summary><strong>Największe pozycje do sprawdzenia ({result.uncertainCount})</strong></summary>
    {result.rows.length?<ul>{result.rows.map(r=><li key={r.id}>{disabled?<span>{r.label}</span>:<a href={"#"+estimateRowAnchor(r.id)}>{r.label}</a>} · {r.lineCost===null?"Do wyceny":money.format(r.lineCost)} · {labels[r.basis]}{r.date&&` · data zapisu ${r.date}`}{r.ambiguous&&" · daty niejednoznaczne"}{r.reference&&<small> · {r.reference}</small>}{r.priceReference&&<small style={{display:"block",overflowWrap:"anywhere"}}>{r.priceReference}</small>}</li>)}</ul>:<small>Brak wskazań w tym widoku. To nie jest potwierdzenie aktualności wszystkich cen.</small>}
    {result.uncertainCount>result.rows.length&&<small>Pokazano 25 największych pozycji, pozostałe pozostają w sumach i wymagają sprawdzenia.</small>}
   </details>
   <small>Najpierw potwierdź największe kwoty i warunki dostawy, najmu, odbioru odpadów oraz zakres. Porównanie nie pobiera ofert, nie zastępuje dostawcy i nie zmienia ceny.</small>
  </div>}
 </details>;
}
