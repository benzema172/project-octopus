"use client";
import {useMemo} from "react";
import styles from "./TenderLoop.module.css";
import {CONTRACT_CATEGORIES,reviewContract,type ContractRevision} from "../../lib/tenders/contract-risk";
const roles={contract:"Umowa",swz:"SWZ",clarification:"Wyjaśnienia"} as const;
export default function TenderContractRisk({documents,history,onDocument}:{documents:readonly ContractRevision[];history?:{total:number|null;partial:boolean};onDocument?:(id:string)=>void}){
 const review=useMemo(()=>reviewContract(documents,history),[documents,history]);
 const present=CONTRACT_CATEGORIES.filter(([k])=>review.categories[k].length>0),missing=CONTRACT_CATEGORIES.filter(([k])=>!review.categories[k].length);
 const signals=Object.values(review.categories).flat().filter(e=>e.signals.length>0).length;
 return <section className={styles.stack} aria-label="Przegląd warunków umowy">
  <h3>Agent ryzyk umownych</h3>
  <div className={styles.listItem}>
   <strong>{present.length}/{CONTRACT_CATEGORIES.length} kategorii z cytatami · {signals} zapisów z konkretnymi przesłankami</strong>
   <small>Odczytano {review.readableCount} z {review.selectedCount} aktualnych rozpoznanych dokumentów; {review.skippedCount} bez użytecznego wyciągu lub powyżej 20 tys. znaków. Pominięte wcześniejsze wersje: {review.olderCount}. {review.partial?"Odczyt częściowy.":"Przejrzano zapisane wyciągi."} Pełna treść umowy może zawierać dodatkowe warunki.</small>
   {review.historyPartial&&<small>Lista dokumentów niepełna lub liczba wersji nieustalona.</small>}{review.documentLimit&&<small>Limit odczytu: 75 dokumentów.</small>}{review.overlong>0&&<small>Pominięto zbyt długie fragmenty ({review.overlong} dopasowań).</small>}
   {!!review.ambiguousTitles.length&&<p role="status" className={styles.notice}>Niejednoznaczne wersje pominięte: {review.ambiguousTitles.join(", ")}.</p>}
   {review.missingLinks>0&&<small>Niektóre cytaty nie mają zewnętrznego odnośnika.</small>}
   <small>Reguły lokalne wskazują zapisy do weryfikacji. Nie oceniają ich prawnie, nie uznają umowy za bezpieczną i nie zmieniają kosztorysu.</small>
  </div>
  {present.map(([key,label])=><details key={key} className={styles.listItem}>
   <summary><strong>{label}</strong> · {review.categories[key].length} fragmentów</summary>
   {review.categories[key].map(e=><article className={styles.stack} key={e.documentId+":"+e.start+":"+e.category} style={{padding:"10px 0",overflowWrap:"anywhere"}}>
    <small>{roles[e.role]} · {e.title} · v{e.version} · {e.page===null?"strona nieustalona":"s. "+e.page} · znaki {e.start+1}–{e.end} wyciągu</small>
    {!!e.signals.length&&<p className={styles.notice}>Do analizy: {e.signals.join(" · ")}</p>}
    {!!e.indicators.length&&<small>Dosłowne wartości / frazy: {e.indicators.join(" · ")}</small>}
    <blockquote style={{margin:0,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{e.excerpt}</blockquote>
    <div className={styles.actions}>{onDocument&&<button type="button" className={styles.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>}{e.sourceUrl&&<a className={styles.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz dokument źródłowy ↗</a>}</div>
   </article>)}
   {review.limited.includes(key)&&<p className={styles.notice}>Pokazano maksymalnie 12 fragmentów tej kategorii; kolejne wymagają przeglądu dokumentów.</p>}
  </details>)}
  {missing.length>0&&<details className={styles.scopeEvidence}><summary>Pozostałe kategorie: brak danych w wyciągach ({missing.length})</summary><p className={styles.muted}>{missing.map(([,label])=>label).join(" · ")}. Nie oznacza to braku takiego warunku w umowie.</p></details>}
 </section>;
}
