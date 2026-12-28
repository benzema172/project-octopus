"use client";
import {useMemo,useState} from "react";
import styles from "./TenderLoop.module.css";
import {compareProjectBoq,type ScopeComparisonEvidence,type ComparisonState} from "@/lib/tenders/project-boq-agent";
import type {ChatDocument} from "@/lib/tenders/document-chat";
const states:Record<ComparisonState,string>={candidate:"Podobny zapis — potwierdź zakres",attribute_difference:"Różne wskazane parametry — do sprawdzenia",unmatched_project:"Projekt: nie znaleziono odpowiednika w wyciągach przedmiaru",unmatched_boq:"Przedmiar: nie znaleziono odpowiednika w wyciągach projektu",unavailable:"Brak drugiej strony porównania"};
function Evidence({row,onDocument}:{row:ScopeComparisonEvidence;onDocument:(id:string)=>void}){
 return <article className={styles.documentSemanticCitation}><small>{row.title} · v{row.version} · {row.page===null?"strona nieustalona":"s. "+row.page} · znak {row.offset+1}</small><blockquote>{row.quote}</blockquote><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onDocument(row.documentId)}>Otwórz zapisany wyciąg</button>{row.sourceUrl&&<a href={row.sourceUrl} className={styles.button} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div></article>;
}
export default function TenderProjectBoqAgent({documents,history,onDocument}:{documents:readonly ChatDocument[];history?:{total:number|null;partial:boolean};onDocument:(id:string)=>void}){
 const [active,setActive]=useState(false),[view,setView]=useState<"review"|"all">("review");
 const result=useMemo(()=>active?compareProjectBoq(documents,history):null,[active,documents,history]);
 return <details className={styles.scopeEvidence} aria-label="Agent projekt kontra przedmiar" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setActive(true);}}>
  <summary><strong>Projekt a przedmiar — porównanie zakresu</strong>{result&&` · ${result.counts.attribute_difference+result.counts.unmatched_project+result.counts.unmatched_boq} do sprawdzenia`}</summary>
  <p className={styles.muted}>Porównanie dosłownych zapisów robót z aktualnych zapisanych wyciągów projektu, STWiORB, OPZ/PFU i przedmiaru. Podobieństwo nie potwierdza ilości ani pełnego ujęcia w kosztorysie.</p>
  {result&&<div className={styles.stack}>
    <p>{result.projectDocs} wyciągów projektu/specyfikacji · {result.boqDocs} przedmiaru · {result.total} grup robót. {result.partial?"Odczyt częściowy.":"Przejrzano zapisane wyciągi."} {result.skipped} niejednoznacznych cytatów pominięto.</p>
    {(!result.projectDocs||!result.boqDocs)&&<p className={styles.notice}>Nie ma czytelnych wyciągów jednej ze stron. Nie można stwierdzić brakującego zakresu.</p>}
    <label className={styles.field}>Pokaż<select value={view} onChange={e=>setView(e.target.value==="all"?"all":"review")}><option value="review">Do sprawdzenia</option><option value="all">Wszystkie grupy</option></select></label>
    {result.rows.filter(r=>view==="all"||r.state!=="candidate").length===0&&<small>Nie znaleziono jednoznacznych rozbieżności lub kandydatur w tym widoku. To nie jest potwierdzenie zgodności.</small>}
    {result.rows.filter(r=>view==="all"||r.state!=="candidate").map(r=><details key={r.key} className={styles.listItem}>
      <summary><strong>{r.label}</strong> · {states[r.state]}</summary>
      {!!r.difference.length&&<p className={styles.notice}>{r.difference.join(" · ")}. To wskazanie do sprawdzenia, nie rozstrzygnięcie hierarchii dokumentów.</p>}
      <strong>Projekt/specyfikacja ({r.projectCount})</strong>{r.project.map(e=><Evidence key={e.id} row={e} onDocument={onDocument}/>)}{!r.project.length&&<small>Brak rozpoznanego cytatu z tej strony.</small>}
      <strong>Przedmiar ({r.boqCount})</strong>{r.boq.map(e=><Evidence key={e.id} row={e} onDocument={onDocument}/>)}{!r.boq.length&&<small>Brak rozpoznanego cytatu z tej strony.</small>}
      {(r.projectCount>r.project.length||r.boqCount>r.boq.length)&&<small>Pokazano maksymalnie cztery cytaty z każdej strony.</small>}
    </details>)}
    <small>Brak odpowiednika nie oznacza braku pozycji w oryginalnym przedmiarze. Weryfikuj rysunki, tabele, ilości i podział na części. Agent nie zmienia żadnej z trzech wycen.</small>
  </div>}
 </details>;
}
