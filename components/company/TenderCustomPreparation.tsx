"use client";
import {useState} from "react";
import {CUSTOM_PREP_LIMIT,customTaskView,warsawDay,type CustomTask} from "../../lib/tenders/custom-preparation";
import {preparationTasks} from "../../lib/tenders/preparation-tasks";
import styles from "./TenderCustomPreparation.module.css";
type Member={id:string;role:string;self:boolean};
type Props={tender:Parameters<typeof customTaskView>[0];canWrite:boolean;busy:boolean;team:Member[]|null;onChange:(operation:unknown)=>Promise<boolean>};
const names={open:"Do wykonania",review:"Do sprawdzenia",done:"Wykonane"};
type Editor={id:string|null;label:string;due:string;minutes:string;assignee:string;after:string[]};
const initial=(t?:CustomTask):Editor=>({id:t?.id??null,label:t?.label??"",due:t?.due??"",minutes:String(t?.minutes??60),assignee:t?.assignee??"",after:t?.after??[]});
export default function TenderCustomPreparation({tender,canWrite,busy,team,onChange}:Props){
 const view=customTaskView(tender),[editor,setEditor]=useState<Editor|null>(null);
 if(!view)return <p role="alert">Zapisany plan zadań własnych wymaga naprawy. Nie nadpisano danych.</p>;
 const tasks=view.tasks,fixed=preparationTasks(tender),all=[...fixed.map(x=>({id:x.id,label:x.label})),...tasks.map(x=>({id:x.id,label:x.label}))],label=(id:string)=>all.find(x=>x.id===id)?.label??id;
 const enabled=canWrite&&["formal","detailed","priced"].includes(tender.status??"");
 const deadline=warsawDay(tender.offer_deadline);
 const total=tasks.reduce((n,x)=>n+x.minutes,0);
 async function submit(){if(!editor)return;const ok=await onChange({kind:editor.id?"edit":"create",id:editor.id,task:{label:editor.label,due:editor.due||null,minutes:Number(editor.minutes),assignee:editor.assignee||null,after:editor.after}});if(ok)setEditor(null);}
 return <div className={styles.root}>
 <div className={styles.head}><div><strong>Własne zadania i zależności</strong><p>{tasks.filter(x=>x.effective==="done").length}/{tasks.length} ukończonych · szacowany nakład {Math.floor(total/60)} h {total%60} min</p></div>{enabled&&<button type="button" disabled={busy||tasks.length>=CUSTOM_PREP_LIMIT} onClick={()=>setEditor(initial())}>+ Dodaj zadanie</button>}</div>
 <p className={styles.hint}>Daty są wewnętrzne (dzień w Polsce), nakład to szacunek, nie harmonogram automatyczny. Ukończenie nie zmienia daty przetargu. Zależności oznaczają wykonanie po poprzedniku, nie równoległy czas pracy.</p>
 {view.stale&&tasks.length>0&&<p role="status" className={styles.warning}>Zmieniono termin lub rewizję źródła. Ukończone zadania wymagają ponownego potwierdzenia po sprawdzeniu zależności.</p>}
 {editor&&enabled&&<form className={styles.editor} onSubmit={e=>{e.preventDefault();void submit();}}>
 <strong>{editor.id?"Edytuj zadanie":"Nowe zadanie"}</strong>
 <label>Nazwa<input required maxLength={180} value={editor.label} onChange={e=>setEditor({...editor,label:e.target.value})}/></label>
 <div className={styles.fields}><label>Termin wewnętrzny<input type="date" max={deadline??undefined} value={editor.due} onChange={e=>setEditor({...editor,due:e.target.value})}/></label><label>Nakład (minuty)<input required type="number" min={0} max={60000} step={1} value={editor.minutes} onChange={e=>setEditor({...editor,minutes:e.target.value})}/></label></div>
 <label>Odpowiedzialność<select disabled={!team} value={editor.assignee} onChange={e=>setEditor({...editor,assignee:e.target.value})}><option value="">Nieprzypisane</option>{editor.assignee&&!team?.some(x=>x.id===editor.assignee)&&<option value={editor.assignee}>Dotychczasowe (dostęp niepotwierdzony)</option>}{team?.map(x=><option key={x.id} value={x.id}>{x.self?"Ty":x.id} ({x.role})</option>)}</select></label>
 {!team&&<small>Użyj przycisku „Pobierz / odśwież uprawniony zespół” powyżej, aby przypisać osobę.</small>}
 <fieldset><legend>Wykonaj po (maks. 10 poprzedników)</legend>{all.filter(x=>x.id!==editor.id).map(x=><label key={x.id} className={styles.check}><input type="checkbox" checked={editor.after.includes(x.id)} disabled={!editor.after.includes(x.id)&&editor.after.length>=10} onChange={e=>setEditor({...editor,after:e.target.checked?[...editor.after,x.id]:editor.after.filter(d=>d!==x.id)})}/>{x.label}</label>)}</fieldset>
 <p className={styles.hint}>Zmiana zadania lub poprzednika wymaga ponownego sprawdzenia ukończonych zależności.</p><div className={styles.actions}><button disabled={busy||!editor.label.trim()} type="submit">Zapisz zadanie</button><button type="button" onClick={()=>setEditor(null)} disabled={busy}>Anuluj</button></div>
 </form>}
 {!tasks.length&&<p className={styles.hint}>Brak własnych zadań.</p>}
 {tasks.map(t=><article key={t.id} className={styles.row}><div className={styles.head}><strong>{t.label}</strong><span className={styles.badge} data-status={t.effective}>{names[t.effective]}</span></div>
 <p>{t.due??"Termin nieustalony"} · {Math.floor(t.minutes/60)} h {t.minutes%60} min {t.due&&deadline&&t.due>deadline&&<strong className={styles.warning}>Termin po dacie ofert</strong>}</p>
 <p>Odpowiedzialność: {t.assignee?(team?.find(x=>x.id===t.assignee)?.self?"Ty":t.assignee+(team?.some(x=>x.id===t.assignee)?"":" (dostęp niepotwierdzony)")):"Nieprzypisane"}</p>
 {t.after.length>0&&<p>Po: {t.after.map(label).join(" · ")}</p>}
 {t.blocked.length>0&&<p className={styles.warning}>Oczekuje na: {t.blocked.map(label).join(" · ")}</p>}
 <small>Ostatni zapis: {new Date(t.at).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"})}</small>
 {enabled&&<div className={styles.actions}><label>Status <select value={t.effective} disabled={busy} onChange={e=>void onChange({kind:"status",id:t.id,status:e.target.value})}><option value="open">Do wykonania</option><option value="review">Do sprawdzenia</option><option value="done" disabled={t.blocked.length>0||!!(t.due&&deadline&&t.due>deadline)}>Wykonane</option></select></label><button type="button" disabled={busy} onClick={()=>setEditor(initial(t))}>Edytuj</button><button type="button" disabled={busy||tasks.some(x=>x.after.includes(t.id))} onClick={()=>{if(window.confirm("Usunąć wyłącznie to zadanie własne?"))void onChange({kind:"delete",id:t.id});}}>Usuń</button></div>}
 </article>)}
 </div>;
}
