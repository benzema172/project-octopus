"use client";
import styles from "./TenderLoop.module.css";
import briefStyles from "./TenderIntelligence.module.css";
import {tenderDecisionBrief} from "@/lib/tenders/decision-brief";
import type {TenderDetailView} from "./tender-workspace-view";
type Props={input:Parameters<typeof tenderDecisionBrief>[0];now:number;onNavigate:(view:TenderDetailView)=>void};
export default function TenderDecisionBrief({input,now,onNavigate}:Props){
 const brief=tenderDecisionBrief(input,now);
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Centrum decyzji">
  <div className={styles.toolbar}><h3>Centrum decyzji</h3><span className={briefStyles.badge} data-level={brief.urgent?"urgent":brief.review?"review":"info"}>{brief.closed?"Zakończony etap":brief.urgent?"Pilne sprawdzenie":brief.review?"Do weryfikacji":"Brak wykrytych sygnałów"}</span></div>
  <div className={briefStyles.metrics}><div data-level="info"><strong>{brief.checked}/{brief.total}</strong><small>Sprawdzenia formalne</small></div><div data-level="urgent"><strong>{brief.urgent}</strong><small>Pilne</small></div><div data-level="review"><strong>{brief.review}</strong><small>Do weryfikacji</small></div></div>
  <p className={styles.muted}>Podsumowanie zapisanych danych, nie analiza kompletności SWZ ani decyzja o starcie.</p>
  {brief.items.length?<ul className={briefStyles.rows}>{brief.items.map(item=><li key={item.id} data-level={item.level}><div><strong>{item.title}</strong><p>{item.description}</p></div><button type="button" className={styles.button} onClick={()=>onNavigate(item.target)}>Sprawdź</button></li>)}</ul>:<p className={styles.muted}>{brief.closed?"Nie wyliczamy otwartych ryzyk dla zamkniętego etapu.":"Brak sygnałów w zapisanych danych; nadal sprawdź źródła i wymagania."}</p>}
 </section>;
}
