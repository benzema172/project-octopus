"use client";
import {useState} from "react";
import {readUnmatchedRuns,UNMATCHED_REASONS,type LedgerRun} from "@/lib/tenders/unmatched-updates";
import s from "./TenderUnmatchedUpdates.module.css";
const date=(v:string)=>new Date(v).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"});
export default function TenderUnmatchedUpdates({runs,canBzpRecovery,canTedRecovery}:{runs:LedgerRun[];canBzpRecovery:boolean;canTedRecovery:boolean}){
 const history=readUnmatchedRuns(runs),[runId,setRunId]=useState(""),[filter,setFilter]=useState("all");
 const selected=history.find(r=>r.id===runId)??history[0];
 const rows=selected?.ledger?.items??[],shown=rows.filter(r=>filter==="all"||r.source===filter);
 return <details className={s.panel}><summary><span><b>Zmiany bez dopasowania</b><small>Rejestr do sprawdzenia na podstawie zapisanych skanów</small></span><strong>{selected?selected.total:"—"}</strong></summary>
 <p>To obserwacje z chwili skanu, nie lista potwierdzonych lokalnych przetargów. Oryginał może być poza obszarem, już odzyskany lub wymagać dodatkowych dowodów. Nic nie jest automatycznie dopisywane ani zmieniane.</p>
 {history.length?<><div className={s.filters}><label>Przebieg<select value={selected.id} onChange={e=>setRunId(e.target.value)}>{history.map(r=><option key={r.id} value={r.id}>{date(r.at)} · {r.total} zmian{r.ledger?"":" (bez szczegółów)"}</option>)}</select></label><label>Źródło<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Wszystkie</option><option value="bzp">BZP</option><option value="ted">TED</option></select></label></div>
 {!selected.ledger?<p role="status">Ten starszy skan zapisał tylko licznik ({selected.total}), nie numery zmian. Nie można odtworzyć listy bez nowych danych.</p>:<><p>Udokumentowano {rows.length} z {selected.total}; {selected.ledger.omitted>0?`brak szczegółów dla ${selected.ledger.omitted} (limit lub nieprawidłowy identyfikator).`:"wszystkie zapisane obserwacje mają identyfikator."} Widoczne: {shown.length}.</p>
 {!shown.length&&<p role="status">Brak zapisanych pozycji w tym widoku.</p>}
 <div className={s.rows}>{shown.map(r=><article key={r.source+":"+r.number}><div><strong>{r.source.toUpperCase()} · {r.number}</strong><span className={s.reason}>{UNMATCHED_REASONS[r.reason]}</span></div><small>Publikacja: {r.publishedAt?date(r.publishedAt):"nieustalona"}</small><small>Wskazany poprzedni numer: {r.prior??"nieustalony"} (nie musi być oryginałem)</small><small>Identyfikator powiązania z odczytu: {r.reference??"nieustalony"}</small><a href={r.sourceUrl} target="_blank" rel="noreferrer">Otwórz oficjalną kartę zmiany ↗</a></article>)}</div></>}
 </>:<p role="status">Brak zakończonych skanów z licznikiem zmian.</p>}
 <p>Po sprawdzeniu ciągłości i miejsca robót skorzystaj z istniejącego formularza odzyskania. Podaj dokładny oryginał i właściwe zmiany; sam poprzedni numer nie wystarczy.</p><div className={s.actions}>{canBzpRecovery&&<a href="#tender-bzp-recovery">Odzyskaj BZP ↓</a>}{canTedRecovery&&<a href="#tender-ted-recovery">Odzyskaj TED ↓</a>}</div>
 <small>Zakres: ostatnie 20 zapisanych przebiegów. W każdym maksymalnie 100 identyfikatorów; ponowne wystąpienie w innym skanie jest osobną obserwacją.</small>
 </details>;
}
