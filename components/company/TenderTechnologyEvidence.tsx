"use client";
import {useMemo,useState} from "react";
import {reviewTechnologicalWorks,type TechReview,type TechEvidence,type TechRowClue} from "@/lib/tenders/technology-agent";
import type {ChatDocument} from "@/lib/tenders/document-chat";
import type {EstimateRow,EstimateLine} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import {estimateRowAnchor} from "./TenderMissingCostReview";
const states:Record<TechReview["state"],string>={candidate:"Dodatnia pozycja — potwierdź pokrycie",pending:"Sprawdź pozycje bez dodatniej ceny",no_match:"Brak rozpoznanej pozycji FULL",context_only:"Wzmianka / warunek — nie potwierdzono obowiązku",no_estimate:"Brak pozycji wariantu FULL"};
const strengths:Record<TechEvidence["strength"],string>={explicit:"Dosłowny zapis o wykonaniu",price_scope:"Zakres ceny – uwzględnij także, gdy warunkowy",conditional:"Warunek / możliwość",negative:"Zapis wyłączający",mention:"Wzmianka"};
const prices:Record<TechRowClue["state"],string>={priced:"Dodatnia cena",pending:"Do wyceny",zero:"Zero / niedodatnia cena",component_missing:"Nie wykazano odrębnego składnika kosztów"};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
type Props={documents:readonly ChatDocument[];history?:{total:number|null;partial:boolean};rows:readonly EstimateRow[];priced:readonly EstimateLine[];onDocument?:(id:string)=>void;navigationDisabled?:boolean};
export default function TenderTechnologyEvidence({documents,history,rows,priced,onDocument,navigationDisabled}:Props){
 const [active,setActive]=useState(false),[filter,setFilter]=useState<"review"|"all">("review");
 const result=useMemo(()=>active?reviewTechnologicalWorks(documents,rows,priced,history):null,[active,documents,rows,priced,history]);
 const attention=result?.items.filter(x=>x.state==="no_match"||x.state==="pending"||x.state==="no_estimate").length;
 return <details className={s.scopeCheck} aria-label="Kontrola robót technologicznych" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setActive(true);}}>
  <summary><strong>Roboty technologiczne — kontrola na podstawie dokumentów</strong>{result&&` · ${attention} do sprawdzenia`}</summary>
  <p className={base.muted}>Lokalne porównanie wymagań z aktualnych zapisanych wyciągów projektu, specyfikacji, OPZ/PFU oraz oznaczonych odpowiedzi zamawiającego z pozycjami FULL. Wskazania nie są potwierdzeniem obowiązku, obmiaru lub ceny.</p>
  {result&&<div className={base.stack}>
   <small>{result.readable}/{result.series} serii z czytelnym wyciągiem · {result.fullRows} pozycji FULL. {result.partial?"Odczyt częściowy.":"Przejrzano zapisane wyciągi."}</small>
   {!result.readable&&<p className={base.notice}>Brak czytelnych wyciągów projektu lub specyfikacji. Nie można ustalić wymaganych robót.</p>}
   <label className={base.field}>Zakres kontroli<select value={filter} onChange={e=>setFilter(e.target.value==="all"?"all":"review")}><option value="review">Do sprawdzenia</option><option value="all">Wszystkie wskazania</option></select></label>
   {!result.items.filter(x=>filter==="all"||x.state!=="candidate").length&&<p>Brak wskazań w tym widoku. To nie potwierdza kompletności kosztorysu.</p>}
   {result.items.filter(x=>filter==="all"||x.state!=="candidate").map(item=><details key={item.key} className={s.scopeCheck}>
    <summary><strong>{item.label}</strong> · {states[item.state]}</summary><p>{item.guidance}</p>
    <strong>Zapisy dokumentów ({item.evidenceCount})</strong>
    {item.evidence.map(e=><article key={e.id} className={base.documentSemanticCitation}><small>{strengths[e.strength]} · {e.title} · v{e.version} · {e.page===null?"strona nieustalona":"s. "+e.page} · znak {e.offset+1}</small><blockquote>{e.quote}</blockquote>{e.priceScopeHeader&&<><small>Nagłówek tej samej listy kosztów · s. {e.priceScopeHeader.page} · znak {e.priceScopeHeader.offset+1}</small><blockquote>{e.priceScopeHeader.quote}</blockquote></>}<div className={base.actions}>{onDocument&&<button type="button" className={base.button} disabled={navigationDisabled} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>}{e.sourceUrl&&<a href={e.sourceUrl} className={base.button} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div></article>)}
    <strong>Wskazówki z FULL ({item.rowCount})</strong>
    {item.rows.length?<ul>{item.rows.map(r=><li key={r.id}>{navigationDisabled?<span>{r.label}</span>:<a href={"#"+estimateRowAnchor(r.id)}>{r.label}</a>} · {r.quantity.toLocaleString("pl-PL")} {r.unit} · {r.source==="boq"?"Przedmiar":r.source==="design"?"Projekt":"Uzupełnienie"} · {prices[r.state]}{r.lineCost!==null&&` (${money.format(r.lineCost)} za całą pozycję)`}</li>)}</ul>:<small>Nie znaleziono odpowiadającej nazwy pozycji. Sprawdź również pozycje zbiorcze i opis technologii.</small>}
    {(item.rowCount>item.rows.length||item.evidenceCount>item.evidence.length)&&<small>Widok ograniczony do maksymalnie 5 cytatów i 8 pozycji.</small>}
   </details>)}
   <small>Wymagany zakres, warunki gruntowe, ilości i wspólne koszty trzeba sprawdzić w oryginale. Nic nie jest dopisywane ani wyceniane automatycznie.</small>
  </div>}
 </details>;
}
