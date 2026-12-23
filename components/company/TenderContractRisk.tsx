"use client";
import {useMemo} from "react";
import styles from "./TenderLoop.module.css";
import {CONTRACT_CATEGORIES,reviewContract,type ContractRevision} from "../../lib/tenders/contract-risk";
export default function TenderContractRisk({documents}:{documents:readonly ContractRevision[]}){
 const review=useMemo(()=>reviewContract(documents),[documents]);
 return <section className={styles.stack} aria-label="Przegląd warunków umowy">
  <h3>Przegląd warunków umowy</h3>
  <p className={styles.muted}>Automatyczne wskazanie fragmentów SWZ i umowy zawierających potencjalnie istotne warunki. To nie jest ocena prawna ani potwierdzenie kompletności dokumentacji. Sprawdź każdy zapis w pełnym aktualnym dokumencie.</p>
  <p className={styles.notice}>Odczytano {review.readableCount} z {review.selectedCount} pobranych dokumentów o tytułach umowy lub SWZ; {review.skippedCount} bez użytecznego wyciągu lub powyżej limitu 20 tys. znaków. Pominięte wcześniejsze wersje: {review.olderCount}. Pozostałe tytuły: {review.excludedCount}. {review.documentLimit?"Limit odczytu: 75 dokumentów.":""} Zakres pełnej dokumentacji pozostaje nieznany.</p>
  {!!review.ambiguousTitles.length&&<p className={styles.notice}>Niejednoznaczne wersje: {review.ambiguousTitles.join(", ")}. Nie ustalono, która wersja obowiązuje.</p>}
  {CONTRACT_CATEGORIES.map(([key,label])=><details key={key} className={styles.listItem}>
   <summary><strong>{label}</strong> · {review.categories[key].length?review.categories[key].length+" fragmentów":"brak danych w wyciągach"}</summary>
   {!review.categories[key].length?<p className={styles.muted}>Nie znaleziono pasującego zapisu w analizowanych wyciągach. Nie oznacza to braku takiego warunku w umowie.</p>:review.categories[key].map((e,i)=><article className={styles.stack} key={e.documentId+":"+e.start+":"+i} style={{padding:"10px 0",overflowWrap:"anywhere"}}>
    <p><strong>{e.title}</strong> · {e.version!=null?"wersja "+e.version:"wersja nieustalona"} · znaki {e.start+1}–{e.end} wyciągu</p>
    {!!e.indicators.length&&<p className={styles.notice}>Wzmianki w tym fragmencie: {e.indicators.join(" · ")}</p>}
    <blockquote style={{margin:0,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{e.excerpt}</blockquote>
    {e.sourceUrl?<a className={styles.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz dokument źródłowy ↗</a>:<p className={styles.muted}>Nie zapisano poprawnego adresu źródła.</p>}
   </article>)}
   {review.limited.includes(key)&&<p className={styles.notice}>Pokazano 12 fragmentów tej kategorii; dalsze wymagają przeglądu dokumentów.</p>}
  </details>)}
 </section>;
}
