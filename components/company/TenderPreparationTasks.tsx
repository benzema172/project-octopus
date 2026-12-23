"use client";
import {preparationTasks,type PrepId,type PrepStatus} from "@/lib/tenders/preparation-tasks";
import styles from "./TenderLoop.module.css";
type Props={tender:Parameters<typeof preparationTasks>[0];busy:boolean;canWrite:boolean;onSave:(id:PrepId,status:PrepStatus)=>Promise<boolean>};
const fmt=(value:string)=>new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
export default function TenderPreparationTasks({tender,busy,canWrite,onSave}:Props){
 const tasks=preparationTasks(tender);
 return <section className={styles.panel} aria-label="Plan przygotowania oferty"><details><summary><strong>Plan przygotowania oferty · {tasks.filter(t=>t.status==="done").length}/{tasks.length} ukończonych</strong></summary>
 <p className={styles.muted}>Wewnętrzne terminy sugerowane są liczone od zapisanej daty ofert (pełne doby). Oficjalne terminy pochodzą z karty, wymagają sprawdzenia na platformie. Brak daty nie jest terminem. Oznaczenie wykonania nie wysyła oferty ani nie potwierdza zgodności.</p>
 {tasks.map(task=><article key={task.id} className={styles.listItem}>
 <strong>{task.label}</strong><p>{task.due?fmt(task.due):"Termin nieustalony"} · {task.due?(task.kind==="official"?"zapisana data zamawiającego":`sugestia wewnętrzna: ${task.offset} dni przed ofertami`):"sprawdź dokumentację"}</p>
 {task.source&&<a href={task.source} target="_blank" rel="noopener noreferrer">Źródło postępowania</a>}
 {task.stale&&<p role="status">Zmieniono datę źródłową — sprawdź ponownie.</p>}
 <label>Status zadania <select value={task.status} disabled={!canWrite||busy} onChange={e=>void onSave(task.id,e.currentTarget.value as PrepStatus)}><option value="open">Do wykonania</option><option value="review">Do sprawdzenia</option><option value="done">Wykonane</option></select></label>
 </article>)}</details></section>;
}
