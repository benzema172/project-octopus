"use client";
import {useEffect,useRef,useState} from "react";
import styles from "./TenderLoop.module.css";
import {generateSwzCandidates,readSwzTaskBook,selectionFor,swzBookCurrent,SWZ_STAGES,SWZ_STATUSES,SWZ_TASK_LIMIT,type SwzDoc,type SwzCandidate,type SwzSelection,type SwzStage,type SwzTaskBook} from "@/lib/tenders/swz-document-tasks";
import {knownDate,validAssignee} from "@/lib/tenders/preparation-tasks";
type Props={workspaceId:string;tenderId:string;documents:readonly SwzDoc[];checklist:unknown;deadline:unknown;canWrite:boolean;busy:boolean;pending:number;onDocument:(id:string)=>void;onSave:(review:{documentKey:string;offerAnchor:string|null;confirmed:true;tasks:SwzSelection[]})=>Promise<boolean>};
type Member={id:string;role:string;self:boolean};
const fmt=(x:string)=>new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"}).format(new Date(x));
const due=(stage:SwzStage,anchor:string|null)=>stage==="offer"?anchor?"Zapisany termin ofert: "+fmt(anchor):"Termin ofert nieustalony":stage==="request"?"Termin po rzeczywistym wezwaniu — nieustalony":stage==="contract"?"Przed umową — konkretna data nieustalona":"Etap i termin nieustalone";
function Citation({source,onDocument}:{source:SwzCandidate["source"];onDocument:(id:string)=>void}){
 return <div style={{overflowWrap:"anywhere"}}><button type="button" className={styles.button} onClick={()=>onDocument(source.documentId)}> {source.title} · v{source.version} · {source.pageLabel===null?"strona nieustalona":"s. "+source.pageLabel} · znak {source.offset+1}</button><p style={{whiteSpace:"pre-wrap"}}>„{source.quote}”</p></div>;
}
function BookView({book,current,onDocument}:{book:SwzTaskBook;current:boolean;onDocument:(id:string)=>void}){
 return <div className={styles.stack}>
 <strong>{current?"Zapisany wykaz":"Wykaz do ponownej weryfikacji — dokumenty, termin lub wyjaśnienia"} · {book.tasks.length} pozycji · {book.tasks.filter(t=>current&&t.status==="ready").length} przygotowano</strong>
 <small>Weryfikacja: {fmt(book.recordedAt)}. Nie potwierdza pełnej dokumentacji ani złożenia oferty.</small>
 {book.tasks.map(t=><article className={styles.listItem} key={t.id} style={{overflowWrap:"anywhere"}}><strong>{t.label} · {SWZ_STAGES[t.stage]} · {current?SWZ_STATUSES[t.status]:"wymaga ponownego sprawdzenia"}</strong><p>{due(t.stage,book.offerAnchor)}{t.internalDue?" · Wewnętrzny termin: "+t.internalDue:""}</p><small>Odpowiedzialność: {t.assignee??"Nieprzypisane"}{t.assignee?" (aktualne uprawnienia sprawdź w zespole)":""}</small><Citation source={t.source} onDocument={onDocument}/></article>)}
 </div>;
}
function Editor({workspaceId,tenderId,checklist,deadline,canWrite,busy,pending,onDocument,onSave,result}:Props&{result:ReturnType<typeof generateSwzCandidates>}){
 const prior=readSwzTaskBook(checklist),anchor=knownDate(deadline),current=swzBookCurrent(prior,result.documentKey,deadline)&&pending===0;
 const [selected,setSelected]=useState<Record<string,SwzSelection>>(()=>Object.fromEntries(result.candidates.filter(c=>prior?.tasks.some(t=>t.id===c.id&&JSON.stringify(t.source)===JSON.stringify(c.source))).map(c=>[c.id,selectionFor(c,prior,current)])));
 const [confirmed,setConfirmed]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(""),[team,setTeam]=useState<Member[]|null>(null),[teamLoading,setTeamLoading]=useState(false),[query,setQuery]=useState(""),[showSaved,setShowSaved]=useState(false),[showLimit,setShowLimit]=useState(25);
 const ctrl=useRef<AbortController|null>(null);
 useEffect(()=>()=>ctrl.current?.abort(),[]);
 const values=Object.values(selected),locked=busy||saving||!canWrite||!result.documentKey||pending>0;
 const priorOmitted=prior?.tasks.filter(t=>!selected[t.id]).length??0;
 function choose(c:SwzCandidate){setConfirmed(false);setSelected(old=>{if(old[c.id]){const next={...old};delete next[c.id];return next;}if(Object.keys(old).length>=SWZ_TASK_LIMIT)return old;return {...old,[c.id]:selectionFor(c,prior,current)};});}
 function patch(id:string,change:Partial<SwzSelection>){setConfirmed(false);setSelected(old=>{const r=old[id];if(!r)return old;const next={...r,...change};if(next.stage==="review"&&next.status==="ready")next.status="review";return {...old,[id]:next};});}
 async function loadTeam(){ctrl.current?.abort();const a=new AbortController();ctrl.current=a;setTeamLoading(true);setError("");setTeam(null);
  try{const r=await fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"preparation-team"}),{cache:"no-store",signal:a.signal});const b=await r.json();if(!r.ok||!Array.isArray(b.members))throw Error("Nie udało się potwierdzić zespołu.");if(!a.signal.aborted)setTeam(b.members.filter((x:Member)=>validAssignee(x?.id)&&["owner","admin","member"].includes(x.role)));}catch(e){if(!a.signal.aborted)setError(e instanceof Error?e.message:"Błąd zespołu.");}finally{if(!a.signal.aborted)setTeamLoading(false);}
 }
 async function save(){
  if(locked||!confirmed||!result.documentKey||values.some(v=>!v.label.trim()||v.stage==="review"&&v.status==="ready"))return;
  if(priorOmitted>0&&!window.confirm("Nowy wykaz zastąpi "+priorOmitted+" wcześniej zapisanych pozycji. Czy potwierdzasz zmianę?"))return;
  setSaving(true);setError("");
  try{if(!await onSave({documentKey:result.documentKey,offerAnchor:anchor,confirmed:true,tasks:values})){setSaving(false);setError("Nie zapisano wykazu. Sprawdź bieżącą wersję i uprawnienia.");}}
  catch{setSaving(false);setError("Nie zapisano wykazu.");}
 }
 const filtered=result.candidates.filter(c=>[c.label,c.source.title,c.source.quote].join(" ").toLocaleLowerCase("pl-PL").includes(query.trim().toLocaleLowerCase("pl-PL")));
 const shown=filtered.slice(0,showLimit);
 return <div className={styles.stack} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
 <p className={styles.notice}>Lista kandydatów z zapisanych wyciągów SWZ i wyjaśnień. Nazwa dokumentu i etap są sugestią na podstawie cytatu; sprawdź aktualną SWZ, wyjątki, części zamówienia i załączniki. To nie jest kompletna lista ani złożenie oferty. Termin ofert pochodzi z karty, pozostałych dat nie wyliczamy z domysłów.</p>
 {prior&&<><button className={styles.button} type="button" onClick={()=>setShowSaved(!showSaved)}>{showSaved?"Ukryj zapisany wykaz":"Pokaż zapisany wykaz ("+prior.tasks.length+")"}</button>{showSaved&&<BookView book={prior} current={current} onDocument={onDocument}/>}</>}
 {prior&&!current&&<p className={styles.notice}>Zmiana dokumentacji, terminu ofert lub oczekujące wyjaśnienia. Zachowana lista wymaga ponownej weryfikacji. Sprawdź ponownie, nie przenosimy statusu gotowości na nowe źródło.</p>}
 <div className={styles.listItem}><strong>{result.candidates.length} kandydatów · {result.coverage.readable}/{result.sourceDocs} odczytanych grup SWZ / wyjaśnień</strong><p>{result.ambiguousDocs} grup z nieustaloną wersją · {result.coverage.truncated} skróconych wyciągów · {result.omitted} pominiętych kandydatów z limitu.</p></div>
 {result.partial&&<p className={styles.notice}>Odczyt częściowy lub niewystarczający. Nie przyjmuj braku wyniku za brak wymagań.</p>}
 {!result.documentKey&&<p className={styles.notice}>Nieustalony zestaw wersji — zapis zablokowany.</p>}
 {!!pending&&<p className={styles.notice}>Są oczekujące wyjaśnienia zamawiającego. Zapis wykazu wstrzymany do ich rozpatrzenia.</p>}
 {!canWrite?<p>Masz dostęp tylko do odczytu. Zatwierdzenie i przypisania wykonuje uprawniony członek zespołu.</p>:<>
 <div className={styles.actions}><button type="button" className={styles.button} disabled={locked||teamLoading} onClick={()=>void loadTeam()}>Pobierz / odśwież uprawniony zespół</button><strong>{values.length}/{SWZ_TASK_LIMIT} wybranych</strong></div>
 <label className={styles.field}>Filtr kandydatów<input value={query} onChange={e=>{setQuery(e.target.value);setShowLimit(25);}}/></label>
 {shown.map(c=>{const r=selected[c.id];return <article className={styles.listItem} key={c.id} style={{minWidth:0,overflowWrap:"anywhere"}}>
 <label><input type="checkbox" checked={!!r} disabled={locked||!r&&values.length>=SWZ_TASK_LIMIT} onChange={()=>choose(c)}/> <strong>{c.label}</strong> · {SWZ_STAGES[c.stage]} (sugestia)</label>
 {c.ambiguous&&<p className={styles.muted}>Kontekst niejednoznaczny: sprawdź obowiązek, wyjątki i etap.</p>}
 <Citation source={c.source} onDocument={onDocument}/>
 {r&&<div className={styles.grid}>
 {c.kind==="other"&&<label className={styles.field}>Nazwa wymaganego dokumentu<input maxLength={150} value={r.label} disabled={locked} onChange={e=>patch(c.id,{label:e.target.value})}/></label>}
 <label className={styles.field}>Potwierdzony etap<select value={r.stage} disabled={locked} onChange={e=>patch(c.id,{stage:e.target.value as SwzStage})}>{Object.entries(SWZ_STAGES).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
 <p>{due(r.stage,anchor)}</p>
 <label className={styles.field}>Własny termin przygotowania (opcjonalny)<input type="date" disabled={locked} value={r.internalDue??""} onChange={e=>patch(c.id,{internalDue:e.target.value||null})}/></label>
 <label className={styles.field}>Status przygotowania<select value={r.status} disabled={locked} onChange={e=>patch(c.id,{status:e.target.value as SwzSelection["status"]})}>{Object.entries(SWZ_STATUSES).map(([v,t])=><option key={v} value={v} disabled={r.stage==="review"&&v==="ready"}>{t}</option>)}</select></label>
 {team?<label className={styles.field}>Odpowiedzialny<select style={{width:"100%",maxWidth:"100%",minWidth:0}} value={r.assignee??""} disabled={locked} onChange={e=>patch(c.id,{assignee:e.target.value||null})}><option value="">Nieprzypisane</option>{r.assignee&&!team.some(m=>m.id===r.assignee)&&<option value={r.assignee} disabled>Brak potwierdzenia aktualnego dostępu</option>}{team.map(m=><option value={m.id} key={m.id}>{m.self?"Ty":m.id} ({m.role})</option>)}</select></label>:<p className={styles.muted}>Odpowiedzialność: {r.assignee??"nieprzypisane"}{r.assignee&&<button type="button" className={styles.button} disabled={locked} onClick={()=>patch(c.id,{assignee:null})}>Usuń przypisanie</button>}</p>}
 </div>}
 </article>;})}
 {!filtered.length&&<p>Brak dopasowań. Sprawdź pełną dokumentację; brak kandydatów nie oznacza braku dokumentów.</p>}
 {shown.length<filtered.length&&<button type="button" className={styles.button} onClick={()=>setShowLimit(n=>n+25)}>Pokaż więcej ({filtered.length-shown.length})</button>}
 {priorOmitted>0&&<p className={styles.notice}>{priorOmitted} zapisanych wcześniej pozycji nie ma w bieżącym wyborze. Zapis zastąpi wykaz.</p>}
 <label><input type="checkbox" checked={confirmed} disabled={locked} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam wybrane dokumenty, ich etap, źródło, terminy i odpowiedzialność po sprawdzeniu aktualnej SWZ. Nie oznacza to kompletności całej oferty.</label>
 <button type="button" className={styles.primary} disabled={locked||!confirmed||values.some(v=>v.label.trim().length<3)||!values.length&&!prior} onClick={()=>void save()}>Zapisz zweryfikowany wykaz</button>
 </>}
 {error&&<p role="alert" className={styles.notice}>{error}</p>}
 </div>;
}
export default function TenderSwzDocumentTasks(props:Props){
 const [open,setOpen]=useState(false);const prior=readSwzTaskBook(props.checklist);
 return <section id="tender-swz-tasks" tabIndex={-1} className={styles.panel} aria-label="Wykaz dokumentów SWZ" style={{minWidth:0,maxWidth:"100%"}}><h3>Wykaz dokumentów SWZ {prior?" · "+prior.tasks.length+" zapisanych":""}</h3><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij wykaz":"Otwórz generator dokumentów"}</button>{open&&<Editor {...props} result={generateSwzCandidates(props.documents)}/>}</section>;
}
