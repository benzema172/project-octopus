"use client";
import {useEffect,useState} from "react";
import styles from "./TenderLoop.module.css";
import intelligenceStyles from "./TenderIntelligence.module.css";
import type {BuyerHistory} from "../../lib/tenders/buyer-history";
import {PHASES} from "./tender-loop-view";
const date=(v:string|null|undefined)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium"}).format(new Date(v)):"Nie ustalono";
const amount=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
function hrefFor(url:string|null){try{const u=new URL(url??"");return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function Link({url,children}:{url:string|null;children:string}){const href=hrefFor(url);return href?<a className={styles.button} href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>:null;}
export default function TenderBuyerHistory({workspaceId,tenderId,buyer}:{workspaceId:string;tenderId:string;buyer?:string|null}){
 const [open,setOpen]=useState(false),[history,setHistory]=useState<BuyerHistory|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!open||!buyer?.trim())return;
  const controller=new AbortController();
  fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"buyer-history"}),{cache:"no-store",signal:controller.signal})
   .then(async r=>{if(!r.ok)throw Error();const v=await r.json();if(!v.history||!Array.isArray(v.history.cases)||v.history.buyer!==buyer)throw Error();return v.history as BuyerHistory;})
   .then(v=>{if(!controller.signal.aborted){setHistory(v);setError(false);}})
   .catch(()=>{if(!controller.signal.aborted){setError(true);setHistory(null);}});
  return()=>controller.abort();
 },[open,buyer,workspaceId,tenderId,retry]);
 if(!buyer?.trim())return null;
 const selected=history?.cases.filter(c=>c.award?.outcome==="selected")??[],cancelled=history?.cases.filter(c=>c.award?.outcome==="cancelled")??[];
 return <details className={styles.panel} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>Profil zamawiającego · historia w naszej bazie</summary>
  {open&&<div className={styles.stack}>
   <h3>{buyer}</h3>
   <p className={styles.muted}>Wyłącznie postępowania w tej przestrzeni firmy, pod identyczną nazwą zamawiającego. Nie jest to pełna historia rynku ani połączenie różnych nazw instytucji.</p>
   {error&&<div className={styles.alert} role="alert">Nie udało się odczytać historii. <button className={styles.button} onClick={()=>{setError(false);setRetry(v=>v+1);}}>Ponów</button></div>}
   {!history&&!error&&<p role="status">Wczytuję historię…</p>}
   {history&&<><div className={intelligenceStyles.metrics}><div data-level="info"><strong>{history.total??"—"}</strong><small>Inne zapisane sprawy</small></div><div data-level="info"><strong>{selected.length}</strong><small>Zapisany wybór oferty</small></div><div data-level="review"><strong>{cancelled.length}</strong><small>Zapisane unieważnienia</small></div></div>
    <p className={styles.muted}>Wyświetlono {history.cases.length}{history.total!==null? ` z ${history.total}`:""} innych postępowań. Liczniki rozstrzygnięć dotyczą tylko widocznych rekordów.{history.eventsTruncated?" Wyniki ograniczone do ostatnich 100 zapisów.":""} Nieznane wyniki nie są przegranymi.</p>
    {!history.cases.length&&<p className={styles.notice}>Nie ma innych postępowań o tej samej nazwie zamawiającego.</p>}
    {history.cases.map(c=><article key={c.id} className={styles.listItem}>
     <div className={styles.toolbar}><strong>{c.title}</strong><span className={styles.chip} data-phase={c.status}>{PHASES[c.status]}</span></div>
     <p className={styles.muted}>Opublikowano: {date(c.publishedAt)} · termin ofert: {date(c.offerDeadline)}</p>
     {c.award?.outcome==="selected"?<p>Odnotowany wybór: <strong>{c.award.bidder}</strong> · {amount(c.award.gross!)} brutto · {date(c.award.publishedAt)}</p>:c.award?.outcome==="cancelled"?<p>Odnotowano unieważnienie · {date(c.award.publishedAt)}</p>:<p className={styles.muted}>Brak zapisanego rozstrzygnięcia w tej historii.</p>}
     <div className={styles.actions}><Link url={c.sourceUrl}>Ogłoszenie</Link>{c.award&&<Link url={c.award.sourceUrl}>Źródło wyniku</Link>}</div>
    </article>)}
   </>}
  </div>}
 </details>;
}
