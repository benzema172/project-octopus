"use client";
import {useMemo,useState} from "react";
import {reviewEstimateQuantities,type QuantityReview} from "@/lib/tenders/quantity-agent";
import type {ChatDocument} from "@/lib/tenders/document-chat";
import type {EstimateRow} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import {estimateRowAnchor} from "./TenderMissingCostReview";
const labels:Record<QuantityReview["state"],string>={quantity:"Inna ilość — zweryfikuj zakres",unit:"Nieporównywalne jednostki",ambiguous:"Wiele zapisów / pozycji — nie sumuj automatycznie",candidate:"Zgodna wartość liczbowa — potwierdź zakres",unknown_unit:"Ilość lub jednostka do sprawdzenia"};
const fmt=(n:number)=>n.toLocaleString("pl-PL",{maximumFractionDigits:4});
type Props={documents:readonly ChatDocument[];history?:{total:number|null;partial:boolean};rows:readonly EstimateRow[];onDocument?:(id:string)=>void;navigationDisabled?:boolean};
export default function TenderQuantityEvidence({documents,history,rows,onDocument,navigationDisabled}:Props){
 const [active,setActive]=useState(false),[filter,setFilter]=useState<"review"|"all">("review");
 const result=useMemo(()=>active?reviewEstimateQuantities(documents,rows,history):null,[active,documents,rows,history]);
 const shown=result?.results.filter(x=>filter==="all"||x.state!=="candidate")??[];
 return <details className={s.scopeCheck} aria-label="Kontrola obmiarów i jednostek" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setActive(true);}}>
  <summary><strong>Obmiary i jednostki — kontrola liczb</strong>{result&&` · ${result.results.filter(r=>r.state!=="candidate").length} wskazań`}</summary>
  <p className={base.muted}>Porównanie pełnych nazw pozycji i jawnie zapisanych ilości w aktualnych wyciągach. Metry i kilometry oraz kilogramy i tony są przeliczane; powierzchnia, objętość, sztuki i komplety pozostają rozdzielone.</p>
  {result&&<div className={base.stack}>
   <small>{result.matched}/{result.fullRows} pozycji z dosłowną kandydaturą · {result.readable}/{result.series} serii dokumentów z odczytem. {result.partial?"Odczyt częściowy.":"Przejrzano zapisane wyciągi."}</small>
   {!result.readable&&<p className={base.notice}>Brak czytelnych wyciągów. Nie można zweryfikować obmiaru.</p>}
   <label className={base.field}>Zakres liczbowy<select value={filter} onChange={e=>setFilter(e.target.value==="all"?"all":"review")}><option value="review">Do sprawdzenia</option><option value="all">Wszystkie kandydatury</option></select></label>
   {!shown.length&&<p>Brak wskazań w tym widoku. To nie jest potwierdzenie wszystkich ilości.</p>}
   {shown.map(item=><details key={item.row.id} className={s.scopeCheck}><summary><strong>{item.row.label}</strong> · {labels[item.state]}</summary>
    <p>{navigationDisabled?<span>Pozycja FULL</span>:<a href={"#"+estimateRowAnchor(item.row.id)}>Pozycja FULL ↗</a>} · {fmt(item.row.quantity)} {item.row.unit} {item.row.reference? "· "+item.row.reference:""}</p>
    {item.delta!==null&&item.delta!==0&&item.canonical&&<p className={base.notice}>Różnica FULL minus wyciąg: {item.delta>0?"+":""}{fmt(item.delta)} {item.canonical}. Nie jest to automatyczna korekta ilości.</p>}
    {item.evidence.map(e=><article key={e.id} className={base.documentSemanticCitation}><small>{e.title} · v{e.version} · {e.page===null?"strona nieustalona":"s. "+e.page} · znak {e.offset+1} · {fmt(e.value)} {e.unit}</small><blockquote>{e.quote}</blockquote><div className={base.actions}>{onDocument&&<button type="button" className={base.button} disabled={navigationDisabled} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>}{e.sourceUrl&&<a href={e.sourceUrl} className={base.button} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div></article>)}
    {item.evidenceCount>item.evidence.length&&<small>Pokazano maksymalnie 5 cytatów. Sprawdź pozostałe zapisy.</small>}
   </details>)}
   <small>Pozycje o odmiennym brzmieniu, ilości z rysunków, obmiary wielowierszowe i pozycje zbiorcze mogą wymagać ręcznego przypisania. Nic nie jest sumowane lub zmieniane automatycznie.</small>
  </div>}
 </details>;
}
