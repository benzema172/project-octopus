"use client";
import {useEffect,useState} from "react";
import type {ChangeFeed,ChangeRow} from "@/lib/tenders/change-feed";
import {groupChangeRows} from "./tender-notification-groups";
import {PHASES} from "./tender-loop-view";
import styles from "./TenderLoop.module.css";
import TenderProcessExport from "./TenderProcessExport";
const fmt=(v:string|null)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"}).format(new Date(v)):"nieustalona";
const filters={all:"Wszystkie",action:"Do sprawdzenia",source:"Ogłoszenia",clarification:"Odpowiedzi",market:"Wyniki",document:"Dokumenty",internal:"Edycje własne"} as const;
function ChangeEntry({row:r,onSelect,grouped=false}:{row:ChangeRow;onSelect:(id:string)=>void;grouped?:boolean}){
 return <article className={grouped?styles.notificationEntry:styles.listItem}>
  <div className={styles.toolbar}><strong>{r.label}</strong><span className={styles.chip} data-phase={r.status}>{PHASES[r.status as keyof typeof PHASES]??r.status}</span>{r.repeatedRecords?.length?<span className={styles.chip}>{r.repeatedRecords.length} powtórnych zapisów</span>:null}</div>
  {!grouped&&<p>{r.title}</p>}<p>{r.summary}</p>{(r.before||r.after)&&<p><b>Termin ofert:</b> {fmt(r.before)} → {fmt(r.after)}</p>}
  {r.sameRevisionDifferentEntries&&<p className={styles.notice} role="status">Ta sama rewizja ma różne zapisy. Sprawdź dowód źródłowy, nie zastępuj jednego drugim.</p>}
  <p className={styles.muted}>Zapisano: {fmt(r.recordedAt)} · publikacja źródła: {fmt(r.publishedAt)} {r.firstSeenAt&&<> · pierwszy odnotowany odczyt: {fmt(r.firstSeenAt)}</>}{r.category==="market"&&<> · powiadomienie: {r.notificationAt?fmt(r.notificationAt):"nieodnotowane"}</>} · {r.sourceType==="scanner"?"skaner":r.sourceType==="recorded"?"zapis ręczny / dowód":"wewnętrzna edycja"}</p>
  {r.repeatedRecords?.length?<details className={styles.notificationRepeat}><summary>Historia identycznych zapisów ({r.repeatedRecords.length})</summary>{r.repeatedRecords.map(d=><small key={d.id}>{fmt(d.recordedAt)} · identyfikator zdarzenia {d.id}</small>)}</details>:null}
  <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onSelect(r.caseId)}>Otwórz kartę</button>{r.sourceUrl?<a className={styles.button} href={r.sourceUrl} target="_blank" rel="noopener noreferrer">Zapisany link źródłowy ↗</a>:<span className={styles.muted}>Brak potwierdzonego odnośnika</span>}{r.action!=="information"&&<span className={styles.chip}>{r.action==="resolved"?"Rozstrzygnięto":"Do sprawdzenia"}</span>}</div>
 </article>;
}
export default function TenderChangeFeed({workspaceId,userId,refreshToken,onSelect}:{workspaceId:string;userId:string;refreshToken:number;onSelect:(id:string)=>void}){
 const [open,setOpen]=useState(false),[feed,setFeed]=useState<ChangeFeed|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0),[filter,setFilter]=useState<keyof typeof filters>("all"),[feedVersion,setFeedVersion]=useState("");
 const requestVersion=workspaceId+":"+refreshToken+":"+retry;
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  fetch("/api/company/tenders/change-feed?"+new URLSearchParams({workspaceId}),{cache:"no-store",signal:controller.signal}).then(async r=>{if(!r.ok)throw Error();const v=await r.json();if(!v.feed||!Array.isArray(v.feed.rows))throw Error();return v.feed as ChangeFeed;}).then(v=>{if(!controller.signal.aborted){setFeed(v);setFeedVersion(requestVersion);setError(false);}}).catch(()=>{if(!controller.signal.aborted){setFeed(null);setError(true);}});
  return ()=>controller.abort();
 },[open,workspaceId,refreshToken,retry,requestVersion]);
 const rows=feed?.rows.filter(r=>filter==="all"||filter==="action"&&r.action==="review"||r.category===filter)??[];const groups=groupChangeRows(rows),repeats=groups.reduce((n,g)=>n+g.repeatCount,0);
 return <details className={styles.panel} onToggle={e=>{if(e.target!==e.currentTarget)return;const next=e.currentTarget.open;setOpen(next);if(next)setRetry(v=>v+1);}}>
  <summary>Centrum monitoringu · zmiany postępowań</summary>
  {open&&<div className={styles.stack}>
   <p className={styles.muted}>Ostatnie maks. 100 zapisanych zdarzeń w tej firmie, niezależnie od filtrów mapy. Nie jest to dowód kompletności źródeł. Automatyczny skan wykrywa wersje ogłoszeń; odpowiedzi, wyniki i dokumenty mogą być dodane ręcznie. „Do sprawdzenia” to wskazówki, nie licznik nieprzeczytanych zmian.</p>
   <TenderProcessExport key={workspaceId+":"+userId} workspaceId={workspaceId} userId={userId} feed={feedVersion===requestVersion&&!error?feed:null} onSelect={onSelect}/>
   {feed&&feedVersion!==requestVersion&&!error&&<p role="status" className={styles.muted}>Aktualizuję zapisane zmiany. Poprzedni odczyt może być nieaktualny.</p>}
   {error&&<div role="alert" className={styles.alert}>Nie udało się odczytać zmian. <button className={styles.button} onClick={()=>{setError(false);setRetry(v=>v+1);}}>Ponów</button></div>}
   {!feed&&!error&&<p role="status">Wczytuję zapisane zmiany…</p>}
   {feed&&<>
    <div className={styles.listItem}><strong>Ostatni zapis skanera: {feed.scan?({ok:"zakończony",partial:"częściowy",error:"błąd",running:"w toku"} as Record<string,string>)[feed.scan.status]??feed.scan.status:"brak danych"}</strong>{feed.scan&&<p>Start: {fmt(feed.scan.startedAt)} · koniec: {fmt(feed.scan.finishedAt)}{feed.scan.sources.length?" · "+feed.scan.sources.map(s=>s.source+": "+s.status).join(", "):" · brak zapisanej listy źródeł"}</p>}<small>Sam status skanu nie potwierdza pełnego monitorowania dokumentacji.</small></div>
    <div className={styles.toolbar}><label>Rodzaj zdarzenia <select value={filter} onChange={e=>setFilter(e.target.value as keyof typeof filters)}>{Object.entries(filters).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><span>{groups.length} grup · {rows.length} zdarzeń{repeats?` · ${repeats} powtórnych zapisów`:""}{feed.truncated?" · starsze poza limitem":""}</span><button type="button" className={styles.button} onClick={()=>setRetry(v=>v+1)}>Odśwież zmiany</button></div>
    {!rows.length&&<p className={styles.notice}>Brak zapisów w tym widoku. Nie oznacza braku zmian na platformach.</p>}
    {groups.map(g=>g.rows.length===1?<ChangeEntry key={g.id} row={g.rows[0]} onSelect={onSelect}/>:<details key={g.id} className={styles.listItem}><summary className={styles.notificationSummary}><b>{g.title}</b><small>{filters[g.category]} · {g.day} · {g.rows.length} powiązanych zdarzeń{g.reviewCount?` · ${g.reviewCount} do sprawdzenia`:""}{g.repeatCount?` · ${g.repeatCount} powtórnych zapisów`:""}</small></summary>{g.rows.map(r=><ChangeEntry key={r.id} row={r} onSelect={onSelect} grouped/>)}</details>)}
   </>}
  </div>}
 </details>;
}
