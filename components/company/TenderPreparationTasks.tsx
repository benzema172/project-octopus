"use client";
import {useEffect,useRef,useState} from "react";
import {validAssignee,preparationTasks,type PrepId,type PrepStatus} from "@/lib/tenders/preparation-tasks";
import TenderCustomPreparation from "./TenderCustomPreparation";
import styles from "./TenderLoop.module.css";
type Member={id:string;role:string;self:boolean};
type Props={onCustomChange?:(operation:unknown)=>Promise<boolean>;workspaceId?:string;tenderId?:string;onAssign?:(id:PrepId,assignee:string|null)=>Promise<boolean>;tender:Parameters<typeof preparationTasks>[0]&{updated_at?:string|null;revision_key?:unknown;source_revision_published_at?:unknown};busy:boolean;canWrite:boolean;onSave:(id:PrepId,status:PrepStatus)=>Promise<boolean>};
const fmt=(value:string)=>new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
export default function TenderPreparationTasks({workspaceId,tenderId,tender,busy,canWrite,onSave,onAssign,onCustomChange}:Props){
 const [team,setTeam]=useState<Member[]|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function loadTeam(){
  if(!workspaceId||!tenderId)return;
  controller.current?.abort();const abort=new AbortController();controller.current=abort;setTeam(null);setLoading(true);setError("");
  try{const response=await fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"preparation-team"}),{cache:"no-store",signal:abort.signal});
   const data=await response.json();if(!response.ok||!Array.isArray(data.members))throw new Error("Nie udało się potwierdzić zespołu.");
   if(!abort.signal.aborted)setTeam(data.members.filter((x:Member)=>validAssignee(x?.id)&&["owner","admin","member"].includes(x.role)));
  }catch{if(!abort.signal.aborted)setError("Nie udało się potwierdzić zespołu. Spróbuj ponownie.");}finally{if(!abort.signal.aborted)setLoading(false);}
 }
 const tasks=preparationTasks(tender);
 return <section className={styles.panel} aria-label="Plan przygotowania oferty"><details><summary><strong>Plan przygotowania oferty · {tasks.filter(t=>t.status==="done").length}/{tasks.length} ukończonych</strong></summary>
 <p className={styles.muted}>Wewnętrzne terminy sugerowane są liczone od zapisanej daty ofert (pełne doby). Oficjalne terminy pochodzą z karty, wymagają sprawdzenia na platformie. Brak daty nie jest terminem. Oznaczenie wykonania nie wysyła oferty ani nie potwierdza zgodności.</p>
 {canWrite&&onAssign&&<p><button type="button" disabled={loading||busy} onClick={()=>void loadTeam()}>{loading?"Sprawdzam dostęp…":"Pobierz / odśwież uprawniony zespół"}</button> <small>Wyłącznie wewnętrzni członkowie z prawem edycji. Identyfikatory zgodne z Ustawieniami firmy; bez zaproszeń i powiadomień.</small></p>}
 {error&&<p role="alert">{error}</p>}
 {tasks.map(task=><article key={task.id} className={styles.listItem}>
 <strong>{task.label}</strong><p>{task.due?fmt(task.due):"Termin nieustalony"} · {task.due?(task.kind==="official"?"zapisana data zamawiającego":`sugestia wewnętrzna: ${task.offset} dni przed ofertami`):"sprawdź dokumentację"}</p>
 {task.source&&<a href={task.source} target="_blank" rel="noopener noreferrer">Źródło postępowania</a>}
 {task.stale&&<p role="status">Zmieniono datę źródłową — sprawdź ponownie.</p>}
 <label>Status zadania <select value={task.status} disabled={!canWrite||busy} onChange={e=>void onSave(task.id,e.currentTarget.value as PrepStatus)}><option value="open">Do wykonania</option><option value="review">Do sprawdzenia</option><option value="done">Wykonane</option></select></label>
 <p>Odpowiedzialność: {task.assignee?(team?.some(m=>m.id===task.assignee)?(team.find(m=>m.id===task.assignee)?.self?"Ty":task.assignee):"zapisana · "+task.assignee+" (aktualny dostęp niepotwierdzony)"):"Nieprzypisane"}</p>
 {canWrite&&onAssign&&team&&<label>Przypisz / zmień odpowiedzialność <select aria-label={"Przypisz: "+task.label} disabled={busy||loading} value={task.assignee??""} onChange={e=>void onAssign(task.id,e.currentTarget.value||null)}><option value="">Nieprzypisane</option>{task.assignee&&!team.some(m=>m.id===task.assignee)&&<option disabled value={task.assignee}>Dotychczasowe przypisanie (brak potwierdzenia dostępu)</option>}{team.map(m=><option key={m.id} value={m.id}>{m.self?"Ty":m.id} ({m.role})</option>)}</select></label>}
 {canWrite&&onAssign&&task.assignee&&!team&&<button type="button" disabled={busy} onClick={()=>void onAssign(task.id,null)}>Usuń przypisanie</button>}
 </article>)}{onCustomChange&&<TenderCustomPreparation key={tender.updated_at??""} tender={tender} busy={busy} canWrite={canWrite} team={team} onChange={onCustomChange}/>}</details></section>;
}
