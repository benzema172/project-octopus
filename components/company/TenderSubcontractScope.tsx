"use client";
import {useState} from "react";
import { reviewSubcontractScope,TRADES,type Trade } from "@/lib/tenders/subcontract-scope";
import s from "./TenderLoop.module.css";

export default function TenderSubcontractScope({input}:{input:Parameters<typeof reviewSubcontractScope>[0]}){
 const [trade,setTrade]=useState<Trade|"all">("all");
 const review=reviewSubcontractScope(input),filtered=review.evidence.filter(e=>trade==="all"||trade===e.trade);
 return <section className={s.panel} aria-label="Zakres dla podwykonawców">
  <details><summary><strong>Potencjalne zakresy podwykonawcze · {Object.keys(TRADES).filter(t=>review.evidence.some(e=>e.trade===t)).length} branż z przesłankami</strong></summary>
  <p className={s.muted}>Wskazówki z zapisanych fragmentów i pozycji, a nie potwierdzone części zamówienia. Nie oznaczają dopuszczenia podwykonawstwa, odrębnego lotu, prawa złożenia oferty ani dostępności zlecenia. Sprawdź SWZ i warunki udziału.</p>
  <label className={s.field}>Filtr branży<select aria-label="Filtr branży podwykonawczej" value={trade} onChange={e=>setTrade(e.target.value as Trade|"all")}><option value="all">Wszystkie branże</option>{Object.entries(TRADES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  {!filtered.length?<p>Brak jednoznacznych wskazówek w zapisanym materiale dla wybranego zakresu. To nie wyklucza robót.</p>:<ul className={s.stack}>{filtered.map((e,i)=><li key={i} className={s.listItem}><strong>{TRADES[e.trade]}</strong> · {e.origin}<p>{e.excerpt}</p>{e.reference&&<p>Odwołanie: {e.reference}</p>}{e.quantity!=null&&<p>Ilość w zapisanej pozycji: {e.quantity} {e.unit}</p>}{e.sourceUrl&&<a href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz zapisane źródło</a>}</li>)}</ul>}
  <p className={s.muted}>Przejrzano {review.documentCount} zapisanych grup dokumentów i {review.rowCount} pozycji przedmiaru/projektu. {review.truncated?"Wyświetlono ograniczony zestaw przesłanek. ":""}Nie analizowano pełnej dokumentacji, nie pobierano plików i nie szacowano cen.</p></details>
 </section>;
}
