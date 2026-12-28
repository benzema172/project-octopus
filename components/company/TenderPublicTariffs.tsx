"use client";
import {useEffect,useState} from "react";
import {parseTariffBatch,type PublicTariff,type tariffCatalog} from "@/lib/tenders/public-tariff-catalog";
import styles from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
type State={groups:ReturnType<typeof tariffCatalog>;records:number;total:number;partial:boolean};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderPublicTariffs({workspaceId,canWrite}:{workspaceId:string;canWrite:boolean}){
 const [active,setActive]=useState(false),[data,setData]=useState<State|null>(null),[raw,setRaw]=useState(""),[preview,setPreview]=useState<PublicTariff[]|null>(null),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[refresh,setRefresh]=useState(0);
 const url="/api/company/tenders/public-tariffs?"+new URLSearchParams({workspaceId});
 useEffect(()=>{if(!active)return;const ctrl=new AbortController();fetch(url,{signal:ctrl.signal,cache:"no-store"}).then(async r=>{const x=await r.json();if(!r.ok||!Array.isArray(x.groups))throw Error(x.error??"Błąd.");if(!ctrl.signal.aborted){setData(x);setError("");}}).catch(e=>{if(!ctrl.signal.aborted)setError(e.message);});return()=>ctrl.abort();},[active,url,refresh]);
 async function save(){if(!preview||!confirmed||busy||!canWrite)return;setBusy(true);setError("");setStatus("");try{const r=await fetch("/api/company/tenders/public-tariffs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,observations:preview,confirmed:true})}),b=await r.json();if(!r.ok)throw Error(b.error??"Błąd zapisu.");setStatus(`Zapisano ${b.saved} nowych obserwacji · bez duplikatów ${b.duplicate}. Kosztorysy bez zmian.`);setPreview(null);setRaw("");setConfirmed(false);setRefresh(i=>i+1);}catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");}finally{setBusy(false);}}
 return <details className={s.editor} aria-label="Publiczne cenniki źródłowe" onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setActive(true);}}>
  <summary><strong>Publiczne cenniki źródłowe</strong>{data&&` · ${data.records} wersji`}</summary>
  <p className={styles.muted}>Osobno od historycznych wycen i ofert. Zapisane stawki netto z datą obowiązywania, konkretnym kodem lub produktem i weryfikowalnym źródłem. Nowa wersja nie nadpisuje starej ani żadnego kosztorysu.</p>
  {data&&<div className={styles.stack}>
   {data.partial&&<p className={styles.notice}>Odczyt częściowy — sprawdź pozostałe źródła.</p>}
   {!data.groups.length&&<p>Brak zapisanych publicznych cenników.</p>}
   {data.groups.map(g=><details key={g.key} className={s.scopeCheck}><summary><strong>{g.provider} · {g.facility} · {g.code}</strong> · {g.conflict?"Sprzeczne wersje — do weryfikacji":g.current?`${money.format(g.current.netPln)}/${g.unit}`:"Brak obowiązującej stawki"}{g.future.length>0&&` · ${g.future.length} przyszłych wersji`}</summary>
    <p>{g.description}</p><ul>{g.records.map(x=><li key={x.effectiveDate+":"+x.sourceSha256}><strong>{money.format(x.netPln)}/{x.unit} netto</strong> · od {x.effectiveDate} · sprawdzono {x.checkedDate} <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło, s. {x.page} ↗</a><small style={{display:"block",overflowWrap:"anywhere"}}>{x.condition}</small></li>)}</ul>
   </details>)}
   <div><button className={styles.button} type="button" onClick={()=>setRefresh(i=>i+1)}>Odśwież rejestr</button></div>
  </div>}
  {canWrite&&<details className={s.scopeCheck}><summary><strong>Zapisz nowe wersje publicznego źródła</strong></summary><p>Wklej JSON z odczytanymi i sprawdzonymi obserwacjami. Zapis wymaga uprawnień administratora oraz potwierdzenia źródła.</p>
   <label className={styles.field}>Obserwacje cennika (JSON)<textarea value={raw} disabled={busy} onChange={e=>{setRaw(e.target.value);setPreview(null);setConfirmed(false);setError("");}}/></label><button className={styles.button} type="button" disabled={!raw.trim()||busy} onClick={()=>{try{const a=parseTariffBatch(JSON.parse(raw));if(!a)throw Error("Sprawdź wymagane pola, daty, cenę netto, kod i źródło.");setPreview(a);setError("");setConfirmed(false);}catch(e){setError(e instanceof Error?e.message:"Błąd JSON.");}}}>Sprawdź podgląd cennika</button>
   {preview&&<><ul>{preview.map(x=><li key={x.provider+x.code+x.effectiveDate+x.sourceSha256}>{x.provider} · {x.facility} · {x.code} · {money.format(x.netPln)}/{x.unit} netto · od {x.effectiveDate} · <a href={x.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a></li>)}</ul>
    <label className={styles.field}><span><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzono każdą stawkę i datę w oficjalnym źródle</span></label>
    <button className={styles.primary} type="button" disabled={!confirmed||busy} onClick={save}>Zapisz wersje cennika</button></>}
  </details>}
  {status&&<p role="status">{status}</p>}{error&&<p role="alert">{error}</p>}
 </details>;
}
