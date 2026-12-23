"use client";
import { tenderFit } from "../../lib/tenders/fit-score";
import styles from "./TenderLoop.module.css";
import intelligenceStyles from "./TenderIntelligence.module.css";
import fitStyles from "./TenderFitScore.module.css";

const statusLabels={match:"Dopasowane",mismatch:"Niedopasowane",unknown:"Nieustalone"} as const;
export default function TenderFitScore({input,onEdit}:{input:Parameters<typeof tenderFit>[0];onEdit?:()=>void}){
 const fit=tenderFit(input);
 const display=fit.score!==null?`${fit.score}%`:fit.coverage===0?"—":`${fit.lower}–${fit.upper}%`;
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Dopasowanie do firmy">
  <div className={styles.toolbar}><h3>Dopasowanie do firmy</h3><span className={intelligenceStyles.badge} data-level={fit.score!==null?"info":"review"}>{fit.score!==null?"Wszystkie kryteria ocenione":"Ocena częściowa"}</span></div>
  <div className={intelligenceStyles.metrics}><div data-level="info"><strong>{display}</strong><small>Ocena 0–100%</small></div><div data-level="info"><strong>{fit.coverage}%</strong><small>Pokrycie danych oceny</small></div><div data-level="info"><strong>{fit.formalChecked}/{fit.formalTotal}</strong><small>Sprawdzenia formalne</small></div></div>
  <div role="img" aria-label={`Punkty potwierdzone ${fit.lower} ze 100, nierozstrzygnięte ${100-fit.coverage}, niedopasowane ${fit.coverage-fit.lower}`} className={fitStyles.bar}>
   <span data-state="match" style={{flexBasis:`${fit.lower}%`}}/><span data-state="unknown" style={{flexBasis:`${100-fit.coverage}%`}}/><span data-state="mismatch" style={{flexBasis:`${fit.coverage-fit.lower}%`}}/>
  </div>
  <p className={styles.muted}>Przedział uwzględnia nieustalone kryteria, a nie przyznaje im zera. Wagi: zasięg 40 pkt, zakres 30 pkt, kwalifikacje 30 pkt. To nie prawdopodobieństwo wygranej ani automatyczna decyzja o starcie.</p>
  <ul className={fitStyles.rows}>{fit.criteria.map(item=><li key={item.id} data-state={item.status}><div><strong>{item.label}</strong><span>{item.explanation}</span></div><small>{statusLabels[item.status]} · {item.weight} pkt</small></li>)}</ul>
  <p className={styles.muted}><strong>Wstępne sygnały z tytułu:</strong> {fit.titleHints.join(", ")||"nie rozpoznano branży"}. {fit.matchingHints.length?`Branże zgodne z profilem: ${fit.matchingHints.join(", ")}. `:"Brak potwierdzonego sygnału branżowego w profilu. "}{fit.keywordMatch?"Rozpoznano również słowo kluczowe z profilu. ":""}To wskazówki do analizy dokumentacji, nie punkty za wykonanie robót.</p>
  {onEdit&&<div><button type="button" className={styles.button} onClick={onEdit}>Uzupełnij ocenę zakresu i kwalifikacji</button></div>}
 </section>;
}
