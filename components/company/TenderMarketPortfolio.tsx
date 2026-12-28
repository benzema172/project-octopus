"use client";
import {useEffect,useState} from "react";
import {marketLearningLabels} from "@/lib/tenders/market-learning";
import type {MarketPortfolio} from "@/lib/tenders/market-portfolio";
import styles from "./TenderLoop.module.css";
import intelligenceStyles from "./TenderIntelligence.module.css";
const amount=(n:number|null)=>n===null?"Nie ustalono":n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
const delta=(n:number|null)=>n===null?"Nie porównano":`${n>0?"+":""}${n.toLocaleString("pl-PL",{maximumFractionDigits:2})}%`;
function hrefFor(url:string|null){try{const u=new URL(url??"");return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function Link({url,children}:{url:string|null;children:string}){const href=hrefFor(url);return href?<a className={styles.button} href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>:null;}
export default function TenderMarketPortfolio({workspaceId,onSelect,refreshToken}:{workspaceId:string;onSelect:(id:string)=>void;refreshToken:number}){
 const [open,setOpen]=useState(false),[portfolio,setPortfolio]=useState<MarketPortfolio|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,format:"market-portfolio"}),{cache:"no-store",signal:controller.signal})
   .then(async r=>{if(!r.ok)throw Error();const v=await r.json();if(!v.portfolio?.totals||!Array.isArray(v.portfolio.rows))throw Error();return v.portfolio as MarketPortfolio;})
   .then(v=>{if(!controller.signal.aborted){setPortfolio(v);setError(false);}}).catch(()=>{if(!controller.signal.aborted){setPortfolio(null);setError(true);}});
  return()=>controller.abort();
 },[open,workspaceId,refreshToken,retry]);
 return <details className={styles.panel} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Analiza własnych przetargów · ceny i rozstrzygnięcia</summary>{open&&<div className={styles.stack}>
  <p className={styles.muted}>Tylko zapisane obserwacje tej firmy, poza filtrami mapy. Ceny brutto do brutto. Hipotetyczny wzorzec nie jest złożoną ofertą; pozycja cenowa nie jest wynikiem oceny kryteriów.</p>
  {error&&<p role="alert" className={styles.alert}>Nie udało się odczytać analizy. <button className={styles.button} onClick={()=>{setError(false);setRetry(v=>v+1);}}>Ponów</button></p>}
  {!portfolio&&!error&&<p role="status">Wczytuję obserwacje rynku…</p>}
  {portfolio&&<><div className={intelligenceStyles.metrics}>
   <div data-level="info"><strong>{portfolio.totals.cases}</strong><small>Sprawy z zapisami</small></div><div data-level="info"><strong>{portfolio.totals.benchmarks}</strong><small>Hipotetyczne wzorce</small></div><div data-level="info"><strong>{portfolio.totals.openings}</strong><small>Otwarcia ofert</small></div><div data-level="info"><strong>{portfolio.totals.selected}</strong><small>Zapisany wybór oferty</small></div><div data-level="review"><strong>{portfolio.totals.cancelled}</strong><small>Unieważnione</small></div><div data-level="review"><strong>{portfolio.totals.unknownAward}</strong><small>Wynik nieznany</small></div>
  </div><p className={styles.muted}>Próba: maks. {portfolio.eventLimit} ostatnich zapisów każdego typu (w tym aktualizacje). {portfolio.truncated?"Starsze zapisy pominięto. ":""}Brak wyniku nie oznacza przegranej. Nie jest to analiza całego rynku.</p>
  <h3>Mediana różnicy wzorca brutto względem</h3><div className={intelligenceStyles.metrics}>{([["Najniższej oferty",portfolio.totals.vsLowest],["Budżetu brutto",portfolio.totals.vsBudget],["Wybranej oferty",portfolio.totals.vsAward]] as const).map(([label,v])=><div key={label} data-level="info"><strong>{delta(v.value)}</strong><small>{label} · n={v.n}</small></div>)}</div>
  <p className={styles.muted}>Dodatni procent oznacza wzorzec droższy od porównywanej kwoty, ujemny – tańszy. Mediany obejmują wyłącznie sparowane, dodatnie ceny. Sprawdź zakres robót przed wykorzystaniem różnic w kolejnym kosztorysie.</p>
  {portfolio.learningSummary&&<details className={styles.auditGroup}><summary>Wnioski do kolejnych wycen · {portfolio.learningSummary.eligible} porównywalnych historycznie</summary>
   <p className={styles.muted}>Próba ucząca wymaga zamrożenia ceny przed zapisanym terminem i publikacją wyniku, poprawnej kalkulacji oraz pełnej historii. Wyłączono {portfolio.learningSummary.excluded} spraw. To nie jest model prawdopodobieństwa wygranej.</p>
   <p>Mediana różnicy wobec środka rynku: <strong>{delta(portfolio.learningSummary.vsMedian.value)}</strong> · n={portfolio.learningSummary.vsMedian.n}. Wobec najniższej: <strong>{delta(portfolio.learningSummary.vsLowest.value)}</strong> · n={portfolio.learningSummary.vsLowest.n}. Wobec wybranej: <strong>{delta(portfolio.learningSummary.vsAward.value)}</strong> · n={portfolio.learningSummary.vsAward.n}.</p>
   <small>{portfolio.learningSummary.eligible<3?"Za mało niezależnych przykładów do uogólniania.":"Różnice opisują zapisane postępowania, nie ceny jednostkowe ani kolejny przetarg."} Nie zmniejszaj automatycznie kosztów o te procenty.</small>
  </details>}
  {!portfolio.rows.length&&<p className={styles.notice}>Nie ma jeszcze zapisanych obserwacji. Uzupełnij sekcję porównania w karcie postępowania.</p>}
  {portfolio.rows.map(r=><article key={r.id} className={styles.listItem}><h3>{r.title}</h3>{r.buyer&&<p>{r.buyer}</p>}<p>Wzorzec hipotetyczny: <strong>{amount(r.benchmark)}</strong>{r.benchmarkRevision!==null?` · rew. ${r.benchmarkRevision}`:""} brutto</p><p>{r.opening?`Otwarcie: ${r.opening.offerCount} ofert · najniższa ${amount(r.opening.lowestGross)} · budżet ${amount(r.opening.budgetGross)}`:"Otwarcie nieznane"}</p>
   {r.hypotheticalRank!==null&&<p>Hipotetyczna pozycja cenowa: {r.hypotheticalRank}{r.hypotheticalRankThrough!==r.hypotheticalRank?`–${r.hypotheticalRankThrough}`:""} (wśród zapisanych ofert i wzorca; nie ranking końcowy).</p>}
   <p>{r.award?.outcome==="selected"?`Zapisany wybór: ${r.award.bidder} · ${amount(r.award.gross)} brutto`:r.award?.outcome==="cancelled"?"Zapisane unieważnienie":"Rozstrzygnięcie nieznane"}</p><p>Różnica wzorca: najniższa {delta(r.vsLowest)} · mediana {delta(r.vsMedian??null)} · budżet {delta(r.vsBudget)} · wybrana {delta(r.vsAward)}</p>{r.learning&&<p className={styles.muted}>{marketLearningLabels[r.learning.status]}{r.learning.distribution?" · Mediana ofert "+amount(r.learning.distribution.median)+" · "+(r.learning.distribution.aboveBudget===null?"budżet nieznany":r.learning.distribution.aboveBudget+" / "+r.learning.distribution.count+" ponad budżetem"):""}</p>}<div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onSelect(r.id)}>Otwórz kartę</button><Link url={r.sourceUrl}>Ogłoszenie</Link><Link url={r.opening?.sourceUrl??null}>Źródło otwarcia</Link><Link url={r.award?.sourceUrl??null}>Źródło rozstrzygnięcia</Link></div></article>)}
  </>}
 </div>}</details>;
}
