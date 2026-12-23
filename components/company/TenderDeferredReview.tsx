"use client";
import {useEffect,useState} from "react";
import styles from "./TenderRotationSettings.module.css";
const STATES={due:"Do ponownego sprawdzenia",waiting:"Oczekuje na kolejną próbę",manual:"Wymaga ręcznej weryfikacji",expired:"Termin minął"} as const;
type State=keyof typeof STATES;
type Item={source:string;external_id:string;title:string|null;work_location:string|null;reason:string|null;source_url:string|null;offer_deadline:string;next_at:string;attempts:number;state:State;revision_conflict:boolean};
type Result={items:Item[];total:number;workspaceTotal:number;counts:Record<State,number>;page:number;pageSize:number;checkedAt:string};
const date=(v:string|null|undefined)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat("pl-PL",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Warsaw"}).format(new Date(v)):"–";
const safeLink=(v:string|null)=>{try{if(!v)return null;const p=new URL(v);return p.protocol==="https:"&&!p.username&&!p.password&&["ezamowienia.gov.pl","ted.europa.eu"].includes(p.hostname)?p.href:null;}catch{return null;}};
export default function TenderDeferredReview({workspaceId,refreshToken=0}:{workspaceId:string;refreshToken?:number}){
 const [open,setOpen]=useState(false),[filter,setFilter]=useState<State|"all">("all"),[page,setPage]=useState(0),[result,setResult]=useState<Result|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(!open)return;
  const abort=new AbortController();let alive=true;
  const params=new URLSearchParams({workspaceId,format:"deferred",filter,page:String(page)});
  fetch(`/api/company/tenders?${params}`,{cache:"no-store",signal:abort.signal}).then(async res=>{const json=await res.json().catch(()=>null);if(!res.ok)throw new Error(json?.error??"Nie odczytano kolejki");const d=json?.deferred;if(!d||!Array.isArray(d.items)||typeof d.total!=="number"||typeof d.workspaceTotal!=="number")throw new Error("Nieprawidłowe dane kolejki");if(alive){setResult(d);setError("");setLoading(false);}}).catch(e=>{if(alive&&!abort.signal.aborted){setError(e instanceof Error?e.message:"Nie odczytano kolejki");setLoading(false);}});
  return()=>{alive=false;abort.abort();};
 },[open,workspaceId,filter,page,refresh,refreshToken]);
 const update=(f:State|"all")=>{setFilter(f);setPage(0);setResult(null);setLoading(true);setError("");};
 return <details className={styles.panel} onToggle={e=>{setOpen(e.currentTarget.open);if(e.currentTarget.open&&!result)setLoading(true);}}><summary className={styles.summary}><span><b>Kandydaci oczekujący na weryfikację</b><small>Oficjalne wskazówki miejsca robót, jeszcze niepotwierdzone.</small></span><strong>{result?.workspaceTotal??"Podgląd"}</strong></summary>
 {open&&<><p className={styles.warning}>To osobna kolejka, a nie potwierdzone postępowania w promieniu. Nie stanowi decyzji o udziale i nie dodaje sztucznej pinezki. Ponowienia odbywają się przy zwykłym skanie; podana data to najwcześniejsza możliwa próba, nie osobny harmonogram.</p>
 <div className={styles.actions}><label className={styles.field}>Stan kolejki<select value={filter} onChange={e=>update(e.target.value as State|"all")}><option value="all">Wszystkie</option>{Object.entries(STATES).map(([v,label])=><option key={v} value={v}>{label}{result?` (${result.counts[v as State]??0})`:""}</option>)}</select></label><button className={styles.button} type="button" onClick={()=>{setLoading(true);setRefresh(r=>r+1);}}>Odśwież</button></div>
 {error&&<p className={styles.error} role="alert">{error}</p>}{loading&&<p role="status">Wczytuję aktualną kolejkę…</p>}
 {!loading&&!error&&result&&<><p className={styles.muted}>Dopasowane: {result.total} · wszystkie: {result.workspaceTotal} · sprawdzono: {date(result.checkedAt)}</p>
 {result.items.length===0?<p>Brak kandydatów w wybranym stanie.</p>:<div className={styles.coverageRows}>{result.items.map(item=><article className={styles.coverageRow} key={item.source+":"+item.external_id}><div><b>{item.title??item.external_id}</b><small>{item.external_id} · {item.source.toUpperCase()}</small><span className={styles.badge} data-tone={item.state==="manual"?"error":item.state==="due"?"warning":"neutral"}>{STATES[item.state]??"Stan nieustalony"}</span></div><div><small>Wskazówka, nie potwierdzony punkt</small><span>{item.work_location??"Nieustalone"}</span><small>{item.reason??"Weryfikacja w toku"}</small></div><div><small>Termin ofert: {date(item.offer_deadline)}</small><span>Próby: {item.attempts}/6 · {item.revision_conflict?"Niespójna rewizja":item.state==="manual"?"Brak automatycznej próby":`Najwcześniej: ${date(item.next_at)}`}</span>{safeLink(item.source_url)&&<a className={styles.button} href={safeLink(item.source_url)!} target="_blank" rel="noreferrer">Oficjalna karta</a>}</div></article>)}</div>}
 <div className={styles.actions}><button type="button" className={styles.button} disabled={page===0} onClick={()=>{setPage(p=>Math.max(0,p-1));setLoading(true);}}>Poprzednia</button><small>Strona {page+1} z {Math.max(1,Math.ceil(result.total/result.pageSize))}</small><button type="button" className={styles.button} disabled={(page+1)*result.pageSize>=result.total} onClick={()=>{setPage(p=>p+1);setLoading(true);}}>Następna</button></div></>}
 </>}
 </details>;
}
