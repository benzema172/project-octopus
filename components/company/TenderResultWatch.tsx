"use client";
import {useEffect,useState} from "react";
import type {buildResultWatch} from "@/lib/tenders/result-watch";
import {PHASES,type Phase} from "./tender-loop-view";
import styles from "./TenderLoop.module.css";
import s from "./TenderRotationSettings.module.css";
type Watch=ReturnType<typeof buildResultWatch>;
type Row=Watch["rows"][number];
const labels:Record<Row["status"],string>={awaiting_opening:"Brak potwierdzonego otwarcia",awaiting_award:"Otwarcie zapisane · oczekuje na rozstrzygnięcie",selected:"Zapisany wybór",cancelled:"Zapisane unieważnienie",review:"Niespójna lub niepełna historia",history_incomplete:"Próba zdarzeń niepełna"};
const date=(v:string)=>new Date(v).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
function safeLink(v:string|null|undefined){try{const u=new URL(v??"");return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function Link({url,title}:{url:string|null|undefined;title:string}){const href=safeLink(url);return href?<a className={s.button} href={href} target="_blank" rel="noopener noreferrer">{title} ↗</a>:null;}
export default function TenderResultWatch({workspaceId,onSelect,refreshToken,canWrite}:{workspaceId:string;onSelect:(id:string)=>void;refreshToken:number;canWrite:boolean}){
 const [open,setOpen]=useState(false),[watch,setWatch]=useState<Watch|null>(null),[error,setError]=useState(""),[retry,setRetry]=useState(0),[busy,setBusy]=useState<string|null>(null),[showFinal,setShowFinal]=useState(false);
 const url="/api/company/tenders/result-watch?workspaceId="+encodeURIComponent(workspaceId);
 useEffect(()=>{if(!open)return;const controller=new AbortController();fetch(url,{signal:controller.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok||!b.watch||!Array.isArray(b.watch.rows))throw Error(b.error??"Błąd odczytu.");if(!controller.signal.aborted){setWatch(b.watch);setError("");}}).catch(e=>{if(!controller.signal.aborted){setWatch(null);setError(e instanceof Error?e.message:"Błąd odczytu.");}});return()=>controller.abort();},[open,url,retry,refreshToken]);
 async function record(row:Row,outcome:"not_found"|"unavailable"){
 if(busy||!row.sourceUrl)return;
 if(!window.confirm(outcome==="not_found"?"Potwierdzasz, że ręcznie sprawdziłeś źródło sprawy i nie znalazłeś nowego komunikatu?":"Potwierdzasz, że ręcznie próbowałeś sprawdzić źródło, ale było niedostępne?"))return;
 setBusy(row.id);setError("");
 try{const r=await fetch("/api/company/tenders/result-watch",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,tenderId:row.id,outcome,confirmed:true,scope:row.scope})});const b=await r.json();if(!r.ok||b.saved!==true)throw Error(b.error??"Błąd zapisu.");setRetry(n=>n+1);}catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");}finally{setBusy(null);}
 }
 return <details className={s.panel} onToggle={e=>setOpen(e.currentTarget.open)}><summary className={s.summary}><span><b>Kontrola otwarć i rozstrzygnięć</b><small>Sprawy obserwowane i zaakceptowane po terminie ofert</small></span><strong>{watch?watch.totals.awaiting+" do kontroli":"Kolejka"}</strong></summary>
 <p className={s.muted}>Kolejka korzysta wyłącznie z zapisanych spraw i dowodów. Nie pobiera kart ani załączników. Termin kontroli to sugerowany przegląd o 20:00, nie gwarancja automatycznego wykrycia przez źródło.</p>
 {error&&<p role="alert" className={s.error}>{error} <button type="button" className={s.button} onClick={()=>setRetry(n=>n+1)}>Odśwież</button></p>}
 {open&&!watch&&!error&&<p role="status">Odczytuję kolejkę…</p>}
 {watch&&<div className={styles.stack}>
 <div className={s.metrics}><div><small>Oczekujące w podglądzie</small><strong>{watch.totals.awaiting}</strong></div><div><small>Zapisany wybór</small><strong>{watch.totals.selected}</strong></div><div><small>Zapisane unieważnienie</small><strong>{watch.totals.cancelled}</strong></div></div>
 <p className={s.muted}>Sprawdzono {watch.checkedCases} z {watch.total} zapisanych spraw po terminie · {date(watch.asOf)}. {watch.caseTruncated?"Podgląd spraw jest częściowy. ":""}{watch.eventTruncated?"Historia zdarzeń częściowa, nie potwierdzamy zakończenia. ":""}Brak komunikatu nie oznacza przegranej lub unieważnienia.</p>
 <label className={styles.check}><input type="checkbox" checked={showFinal} onChange={e=>setShowFinal(e.target.checked)}/>Pokaż również zapisane rozstrzygnięcia</label>
 {!watch.rows.filter(r=>showFinal||!["selected","cancelled"].includes(r.status)).length&&<p className={s.notice}>Brak oczekujących spraw w sprawdzonym zbiorze.</p>}
 <div className={s.coverageRows}>{watch.rows.filter(r=>showFinal||!["selected","cancelled"].includes(r.status)).map(row=><article key={row.id} className={s.coverageRow}><div><b>{row.title}</b><small>{row.reference??"Bez numeru"} · {PHASES[row.phase as Phase]??row.phase}</small><small>Termin ofert: {date(row.deadline)}</small><span className={s.badge} data-tone={row.status==="selected"||row.status==="cancelled"?"ok":"warning"}>{labels[row.status]}</span></div><div>{row.nextReviewDay&&<small>Plan kontroli: {row.nextReviewDay}, 20:00{row.dueToday?" · kontrola dzisiejsza niepotwierdzona":""}</small>}{row.lastCheck&&<small>Ostatnia ręczna: {date(row.lastCheck.at)} · {row.lastCheck.outcome==="not_found"?"bez nowego komunikatu":"źródło niedostępne"}</small>}{row.opening&&<small>Zapis otwarcia: {date(row.opening.publishedAt)}</small>}{row.award&&<small>Zapis rozstrzygnięcia: {date(row.award.publishedAt)}</small>}<Link url={row.opening?.sourceUrl} title="Dowód otwarcia"/><Link url={row.award?.sourceUrl} title="Dowód rozstrzygnięcia"/></div><div><Link url={row.sourceUrl} title="Otwórz źródło"/><button type="button" className={s.button} onClick={()=>onSelect(row.id)}>Karta sprawy</button>{canWrite&&row.nextReviewDay&&row.sourceUrl&&<><button type="button" className={s.button} disabled={busy!==null} onClick={()=>void record(row,"not_found")}>Sprawdzono: bez zmian</button><button type="button" className={s.button} disabled={busy!==null} onClick={()=>void record(row,"unavailable")}>Źródło niedostępne</button></>}</div></article>)}</div>
 </div>}
 </details>;
}
