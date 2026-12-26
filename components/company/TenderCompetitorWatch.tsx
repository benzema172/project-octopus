"use client";
import {useEffect,useState} from "react";
import type {CompetitorAlert,WatchState} from "@/lib/tenders/competitor-watch";
import {WATCH_LIMIT} from "@/lib/tenders/competitor-watch";
import styles from "./TenderLoop.module.css";
import s from "./TenderRotationSettings.module.css";
type Group={key:string;names:string[];nip:string|null;regon:string|null};
type Data={revision:number;watches:WatchState["watches"];acknowledgedCount:number;groups:Group[];catalogCount:number;catalogPartial:boolean;limit:number;alerts:CompetitorAlert[];checked:number;total:number;partial:boolean;reviewCount:number;inactive:string[];asOf:string};
const date=(v:string)=>new Date(v).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
const money=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderCompetitorWatch({workspaceId,refreshToken,onSelect}:{workspaceId:string;refreshToken:number;onSelect:(id:string)=>void}){
 const [open,setOpen]=useState(false),[reload,setReload]=useState(0),[query,setQuery]=useState(""),[search,setSearch]=useState(""),[selected,setSelected]=useState(""),[result,setResult]=useState<{key:string;data:Data}|null>(null),[error,setError]=useState<{key:string;message:string}|null>(null),[saving,setSaving]=useState(false);
 const url="/api/company/tenders/competitor-watch?"+new URLSearchParams({workspaceId,...(open?{catalog:"1",q:search}:{})});
 const key=url+":"+refreshToken+":"+reload;
 const data=result?.key===key?result.data:null,problem=error?.key===key?error.message:null;
 useEffect(()=>{const abort=new AbortController();fetch(url,{signal:abort.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok||!Array.isArray(b.alerts)||!Array.isArray(b.groups)||!Array.isArray(b.watches)||!Number.isSafeInteger(b.revision))throw Error(b.error??"Błąd odczytu.");if(!abort.signal.aborted){setResult({key,data:b});setError(null);}}).catch(e=>{if(!abort.signal.aborted){setResult(null);setError({key,message:e instanceof Error?e.message:"Błąd odczytu."});}});return()=>abort.abort();},[url,key]);
 async function action(change:unknown){
  if(!data||saving)return;setSaving(true);setError(null);
  try{const r=await fetch("/api/company/tenders/competitor-watch",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,revision:data.revision,change})});const b=await r.json();if(!r.ok||b.saved!==true)throw Error(b.error??"Nie zapisano.");setSelected("");setResult(null);setReload(n=>n+1);}catch(e){setResult(null);setError({key,message:e instanceof Error?e.message:"Błąd zapisu; odśwież przed ponowieniem."});}finally{setSaving(false);}
 }
 const active=new Set(data?.watches.map(w=>w.key)??[]),available=data?.groups.filter(g=>!active.has(g.key))??[];
 return <details className={s.panel} aria-label="Alerty konkurentów" onToggle={e=>setOpen(e.currentTarget.open)}>
 <summary className={s.summary}><span><b>Alerty o wygranych konkurentów</b><small>Prywatna lista obserwacji · potwierdzone wybory w 60 km</small></span><strong data-tone={problem?"error":data?.alerts.length?"warning":undefined}>{problem?"Błąd kontroli":data?data.alerts.length+" nowych":"Odczyt…"}</strong></summary>
 {open&&<><p className={s.notice}>Powiadomienia dotyczą tylko aktualnych, jednoznacznie przypisanych wyborów opublikowanych po włączeniu obserwacji. Odczyt w aplikacji, przy otwarciu widoku i odświeżeniu; bez nowych skanów, e-maili i powiadomień zewnętrznych. Historia prywatna dla Twojego konta.</p>
 <div className={s.actions}><button type="button" className={s.button} disabled={saving} onClick={()=>{setResult(null);setError(null);setReload(n=>n+1);}}>Odśwież alerty</button></div>
 {problem&&<p role="alert" className={s.error}>{problem}</p>}{!data&&!problem&&<p role="status">Odczytuję aktualne dowody…</p>}
 {data&&<div className={styles.stack}>
 <div className={s.metrics}><div><small>Nowe wybory</small><strong>{data.alerts.length}</strong></div><div><small>Obserwowane firmy</small><strong>{data.watches.length}/{WATCH_LIMIT}</strong></div><div><small>Przejrzane alerty (historia)</small><strong>{data.acknowledgedCount}</strong></div></div>
 <p className={s.muted}>Sprawdzono {data.checked}/{data.total} kandydatów z zapisanych danych · {date(data.asOf)}. {data.partial?"Odczyt częściowy, nie oznacza braku innych wyborów. ":""}{data.reviewCount?data.reviewCount+" spraw nie spełnia warunków powiadomienia (np. korekta, niepewne źródło lub miejsce robót).":""}</p>
 {!data.alerts.length&&<p className={s.notice}>Brak nowych potwierdzonych wyborów w odczytanym zbiorze.</p>}
 <div className={s.coverageRows}>{data.alerts.map(a=><article className={s.coverageRow} key={a.key+":"+a.caseId}><div><span className={s.badge} data-tone="ok">Nowy wybór</span><b>{a.company}</b><small>{a.title}</small><small>{a.places.map(p=>p.label+" ("+p.distance.toLocaleString("pl-PL")+" km)").join(" · ")}</small></div><div><strong>{money(a.gross)} brutto</strong><small>Opublikowano: {date(a.publishedAt)}</small><a className={s.button} href={a.sourceUrl} target="_blank" rel="noreferrer">Otwórz źródło ↗</a></div><div><button type="button" className={s.button} onClick={()=>onSelect(a.caseId)}>Karta sprawy</button><button type="button" className={s.primary} disabled={saving} onClick={()=>void action({action:"ack",key:a.key,caseId:a.caseId,eventId:a.eventId,publishedAt:a.publishedAt})}>Oznacz jako przejrzany</button></div></article>)}</div>
 <h4>Moje obserwacje</h4>
 {data.watches.map(w=>{const group=data.groups.find(g=>g.key===w.key);return <article className={styles.listItem} key={w.key} style={{overflowWrap:"anywhere",minWidth:0}}><strong>{group?.names[0]??"Identyfikator wymaga ponownego potwierdzenia"}</strong><p>{group?"NIP "+(group.nip??"—")+" · REGON "+(group.regon??"—"):"Tożsamość zmieniła się lub kartoteka jest niepełna. Nie generujemy alertu."} · od {date(w.since)}</p><button type="button" className={s.button} disabled={saving} onClick={()=>void action({action:"unfollow",key:w.key})}>Przestań obserwować</button></article>;})}
 <h4>Dodaj wykonawcę z kartoteki</h4><form className={s.actions} onSubmit={e=>{e.preventDefault();setSelected("");setSearch(query.trim());}}><label className={styles.field} style={{minWidth:0,flex:"1 1 180px"}}>Nazwa, NIP lub REGON<input value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/></label><button className={s.button} type="submit">Szukaj</button></form>
 <label className={styles.field}>Dokładna tożsamość<select style={{width:"100%",maxWidth:"100%",minWidth:0}} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Wybierz firmę</option>{available.map(g=><option key={g.key} value={g.key}>{g.names[0]?.slice(0,100)} · {g.nip??g.regon}</option>)}</select></label>
 {!available.length&&<p className={s.muted}>Brak dostępnych potwierdzonych wykonawców w tym wyniku. Dodaj dowód tożsamości w kartotece organizacji w karcie postępowania.</p>}
 {data.catalogPartial&&<p className={s.muted}>Lista katalogu ograniczona; doprecyzuj wyszukiwanie. Jeśli kartoteka jest niepełna, zapis nowej obserwacji nie zostanie przyjęty.</p>}
 <button type="button" className={s.primary} disabled={!available.some(g=>g.key===selected)||saving||active.size>=WATCH_LIMIT||data.revision+active.size+2>data.limit} onClick={()=>void action({action:"follow",key:selected})}>Obserwuj od teraz</button>
 <small>Wcześniejsze rozstrzygnięcia nie są nowymi alertami. {data.revision}/{data.limit} zapisów historii.</small>
 </div>}</>}
 </details>;
}
