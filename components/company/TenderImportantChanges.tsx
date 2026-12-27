"use client";
import {useMemo,useState} from "react";
import {importantSourceChanges,pendingClarificationCount,type SourceChangeSignal} from "../../lib/tenders/important-changes";
import {formatTenderDeadline} from "../../lib/tenders/offer-review";
import styles from "./TenderLoop.module.css";
import s from "./TenderImportantChanges.module.css";
type Event=Parameters<typeof importantSourceChanges>[0][number];
function ChangeRow({row}:{row:SourceChangeSignal}){
 return <li className={s.row} data-state={row.state} data-latest={row.latestRecorded}>
  <div className={s.heading}><span className={s.badge}>{row.state==="changed"?"Zmiana terminu ofert":row.state==="same"?"Termin bez odnotowanej zmiany":"Termin do weryfikacji"}</span>{row.latestRecorded&&<small>Ostatnie zapisane zdarzenie</small>}</div>
  <strong>{row.title}</strong>
  <small>{row.recordedAt?formatTenderDeadline(row.recordedAt):"Czas zapisu nieustalony"}</small>
  {(row.state==="changed"||row.state==="unknown"&&(row.before!==null||row.after!==null))&&<div className={s.dates}><div><small>Poprzedni</small><span>{formatTenderDeadline(row.before)}</span></div><b aria-hidden="true">→</b><div><small>Nowy zapis w zdarzeniu</small><span>{formatTenderDeadline(row.after)}</span></div></div>}{row.state==="unknown"?<small>Nie ma obu potwierdzonych dat i godzin. Sprawdź ogłoszenie i załączniki.</small>:row.state==="same"?<small>Ta sama chwila w obu zapisach. Zakres dokumentów może się różnić.</small>:null}
  {row.latestRecorded&&row.card==="differs"&&<small className={s.review}>Termin w ostatnim zapisanym zdarzeniu różni się od terminu karty. Nie zmieniono go automatycznie.</small>}
  {row.latestRecorded&&row.card==="matches"&&<small>Nowa data ze zdarzenia jest zgodna z zapisem karty; nie jest to niezależna weryfikacja źródła.</small>}
  {row.source?<a href={row.source} target="_blank" rel="noopener noreferrer">Otwórz źródło ↗</a>:<small>Brak zapisanego bezpiecznego linku źródłowego.</small>}
 </li>;
}
export default function TenderImportantChanges({events,pending,offerDeadline,partial}:{events:readonly Event[];pending?:readonly Event[];offerDeadline?:string|null;partial?:boolean}){
 const rows=useMemo(()=>importantSourceChanges(events,offerDeadline),[events,offerDeadline]),count=useMemo(()=>pendingClarificationCount(events,pending),[events,pending]),[expanded,setExpanded]=useState(false);
 const changed=rows.filter(r=>r.state==="changed").length,unknown=rows.filter(r=>r.state==="unknown").length;
 return <section className={styles.panel+" "+s.panel} aria-label="Zmiany opublikowane w źródłach">
  <h3>Zmiany opublikowane w źródłach</h3>
  <div className={s.summary} aria-label="Najważniejsze zmiany">
   {changed>0&&<span data-state="changed">Zmiany terminu w zapisach: {changed}</span>}
   {unknown>0&&<span data-state="unknown">{unknown} do weryfikacji</span>}
   {count.count>0&&<button type="button" className={styles.button+" "+s.pending} onClick={()=>{const target=document.getElementById("tender-clarification-queue");target?.focus({preventScroll:true});target?.scrollIntoView({block:"start"});}}>{count.authoritative?"":"W widocznych zdarzeniach: "}Odpowiedzi do rozpatrzenia: {count.count} ↓</button>}
  </div>
  {partial&&<p className={styles.notice}>Historia zdarzeń jest częściowa. Liczniki dotyczą odczytanych zapisów, nie wszystkich zmian postępowania.</p>}
  {!rows.length?<p className={styles.muted}>W dostępnych zapisach nie ma zmian źródłowych. Odpowiedzi i załączniki sprawdzaj również u zamawiającego.</p>:<>
   <ul className={s.list}>{rows.slice(0,3).map(row=><ChangeRow key={row.id} row={row}/>)}</ul>
   {rows.length>3&&<details onToggle={e=>setExpanded(e.currentTarget.open)}><summary>Pozostałe zapisane zmiany ({rows.length-3})</summary>{expanded&&<ul className={s.list}>{rows.slice(3).map(row=><ChangeRow key={row.id} row={row}/>)}</ul>}</details>}
  </>}
 </section>;
}
