"use client";
import {useMemo,useState} from "react";
import {reviewPhysicalCosts,type PhysicalCostItem} from "@/lib/tenders/physical-cost-agent";
import type {EstimateRow,EstimateLine} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import {estimateRowAnchor} from "./TenderMissingCostReview";
const labels={equipment:"Sprzęt",transport:"Transport",disposal:"Odbiór / zagospodarowanie"} as const;
const basis:Record<PhysicalCostItem["basis"],string>={calculator:"Spójny zapis kalkulatora",reference:"Ręczna stawka ze wskazanym źródłem",unverified:"Brak wskazanego źródła stawki",pending:"Nie wliczono do poprawnego subtotalu"};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderPhysicalCostEvidence({rows,priced,disabled}:{rows:readonly EstimateRow[];priced:readonly EstimateLine[];disabled:boolean}){
 const [active,setActive]=useState(false),result=useMemo(()=>active?reviewPhysicalCosts(rows,priced):null,[active,rows,priced]);
 const link=(id:string,label:string)=>disabled?<span>{label}</span>:<a href={"#"+estimateRowAnchor(id)}>{label}</a>;
 return <details className={s.scopeCheck} aria-label="Kontrola podstaw sprzętu i transportu" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setActive(true);}}>
  <summary><strong>Sprzęt, transport i urobek — podstawy kosztów</strong></summary>
  <p className={base.muted}>Rzeczywiste zapisane składniki FULL. Nie dodajemy do nich nowej ceny i nie uznajemy ręcznej stawki za ofertę dostawcy. Nie sumuj ponownie pozycji zbiorczych z jej składnikami.</p>
  {result&&<div className={base.stack}>
   <small>{result.fullRows} pozycji FULL. {result.partial?"Widok ograniczony do poprawnie wycenionych składników i największych wskazań.":"Przejrzano zapisane składniki."} Konieczna osobna kontrola zakresu i warunków wykonania.</small>
   {result.review.map(g=><details key={g.key} className={s.scopeCheck}><summary><strong>{labels[g.key]}</strong> · {money.format(g.total)} netto · {g.count} składników · {g.needs} bez powiązanego kalkulatora</summary>
   <p>{g.calculator} z podstawą kalkulatora · {g.pending} poza poprawnym subtotalem. Suma składników, nie suma ofert.</p>
   {g.items.length?<ul>{g.items.map(r=><li key={r.id}>{link(r.id,r.label)} · {r.value===null?"Do wyceny":money.format(r.value)} · {basis[r.basis]}{r.reference&&<small> · {r.reference}</small>}{r.priceReference&&<small> · {r.priceReference}</small>}</li>)}</ul>:<small>Nie ma dodatniej wartości tego składnika.</small>}
   {g.count>g.items.length&&<small>Pokazano 20 największych zapisanych składników; suma obejmuje wszystkie.</small>}</details>)}
   {result.excavationCount>0&&<details className={s.scopeCheck}><summary><strong>{result.excavationCount} pozycji ziemnych z opisem wywozu, bez kosztu transportu i odbioru w składnikach</strong></summary><p>Sprawdź odrębne pozycje i powiązania bilansu; nie doliczaj bez rozstrzygnięcia.</p><ul>{result.excavationClues.map(r=><li key={r.id}>{link(r.id,r.label)}{r.reference&&` · ${r.reference}`}</li>)}</ul></details>}
   {result.groundwater.length>0&&<details className={s.scopeCheck}><summary><strong>Wskazówki dotyczące pomp i odwodnienia</strong></summary><p>Rozdziel najem, osprzęt, zasilanie i odprowadzenie wody. Agregat lub pompa mogą obsługiwać inny zakres — potwierdź przypisanie.</p><ul>{result.groundwater.map(r=><li key={r.id}>{link(r.id,r.label)} · {r.basis==="plan"?"Zapisano plan odwodnienia":r.basis==="equipment"?"Zapisano kalkulator sprzętu":"Ręczna pozycja"}</li>)}</ul></details>}
   {(result.soil.length>0||result.dewatering.length>0)&&<details className={s.scopeCheck}><summary><strong>Powiązania bilansu i możliwy powtórzony obszar odwodnienia</strong></summary><ul>{result.soil.map((r,i)=><li key={r.rowId+":"+i}>{link(r.rowId,"Otwórz pozycję bilansu")} · {r.message}</li>)}{result.dewatering.map(r=><li key={r.rowId}>{link(r.rowId,"Otwórz pozycję odwodnienia")} · {link(r.prior,"druga pozycja")} — identyczny zapis strefy, sprawdź nakładkę.</li>)}</ul></details>}
   <small>Weryfikuj liczbę kursów, tony, objętość w stanie rodzimym i luźnym, podstawę najmu, rozładunek, miejsce odbioru i możliwość ponownego użycia. Nic nie jest zmieniane automatycznie.</small>
  </div>}
 </details>;
}
