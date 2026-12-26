"use client";
import {useEffect,useState} from "react";
import type {competitorProfile} from "@/lib/tenders/competitor-profile";
import styles from "./TenderLoop.module.css";
type Profile=NonNullable<ReturnType<typeof competitorProfile>>;
type Props={workspaceId:string;tenderId:string;groupKey:string;version:string;onSelect:(id:string)=>void};
const labels={win:"Potwierdzony wybór",loss:"Potwierdzona przegrana",cancelled:"Unieważniono",unresolved:"Wynik nieustalony",scope_unknown:"Zakres nieporównywalny lub niepotwierdzony",historical:"Powiązanie historyczne"};
const geoLabels:Record<string,string>={inside:"W promieniu 60 km",all_inside:"Wszystkie miejsca w promieniu 60 km",outside:"Poza 60 km",all_outside:"Wszystkie miejsca poza 60 km",mixed:"Zakres mieszany",borderline:"Granica obszaru",unknown:"Lokalizacja nieustalona"};
const pln=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderCompetitorProfile(props:Props){
 const [open,setOpen]=useState(false),[reload,setReload]=useState(0),[result,setResult]=useState<Profile|null>(null),[error,setError]=useState(""),[page,setPage]=useState(0);
 useEffect(()=>{if(!open)return;const abort=new AbortController();const q=new URLSearchParams({workspaceId:props.workspaceId,tenderId:props.tenderId,profile:props.groupKey});
 fetch("/api/company/tenders/organizations?"+q,{signal:abort.signal,cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok||!d.profile||d.profile.key!==props.groupKey||!Array.isArray(d.profile.rows))throw Error(d.error||"Nie odczytano profilu.");if(!abort.signal.aborted)setResult(d.profile);}).catch(e=>{if(!abort.signal.aborted){setResult(null);setError(e instanceof Error?e.message:"Błąd odczytu.");}});return()=>abort.abort();},[open,props.workspaceId,props.tenderId,props.groupKey,props.version,reload]);
 const refresh=()=>{setResult(null);setError("");setPage(0);setReload(n=>n+1);};
 return <section className={styles.listItem} aria-label="Profil wykonawcy" style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
 <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>{setResult(null);setError("");setPage(0);setOpen(!open);}}>{open?"Zamknij profil wykonawcy":"Otwórz profil wykonawcy"}</button>{open&&<button type="button" className={styles.button} onClick={refresh}>Ponów weryfikację</button>}</div>
 {open&&<><p className={styles.notice}>Wyłącznie zapisane, ręcznie potwierdzone tożsamości i aktualne źródła. Nie jest to pełna historia działalności ani dowód wykonania kontraktu. Nie wyliczamy rankingu skuteczności ani nie prognozujemy z małej próby.</p>
 {error&&<p role="alert">{error}</p>}{!result&&!error&&<p role="status">Weryfikacja zapisanych źródeł…</p>}
 {result&&<div className={styles.stack}>
 <h4>Wyniki w potwierdzonym obszarze 60 km</h4>
 <div className={styles.actions}><strong style={{color:"var(--success, #15803d)"}}>Wybrane: {result.wins}</strong><strong>Przegrane: {result.losses}</strong><span>Unieważnione: {result.cancelled}</span><span>Nieustalone: {result.unresolved}</span></div>
 <p>Sprawdzono {result.checked}/{result.linkedCases} powiązanych spraw; w obszarze: {result.localCount}. Poza obszarem, na granicy i bez potwierdzonego miejsca: {result.checked-result.localCount}. {result.partial?"Odczyt częściowy — brak podstaw do pełnych wniosków.":""}</p>
 {!result.rows.length&&<p>Brak powiązanych obserwacji wykonawcy. Nie oznacza braku ofert na rynku.</p>}
 {result.rows.slice(page*8,(page+1)*8).map(r=><article key={r.caseId} className={styles.listItem}><strong>{r.title}</strong><p>{labels[r.outcome]} · {geoLabels[r.geo.range]??"Lokalizacja nieustalona"}</p>
 {r.geo.places.length>0&&<p>{r.geo.places.map(p=>p.label+" ("+p.distance.toLocaleString("pl-PL")+" km)").join(" · ")}</p>}
 <small>{r.geo.basis??"Brak dowodu miejsca robót"} · {r.industry.length?r.industry.join(", ")+" (klasyfikacja z oryginalnego CPV)":"Branża nieustalona w oryginalnych kodach"}{r.cpv?.length?" · CPV "+r.cpv.join(", "):""}</small>
 {r.opening&&<p>Oferta wykonawcy: <strong>{pln(r.opening.gross)} brutto</strong> · <a href={r.opening.url} target="_blank" rel="noreferrer">Otwarcie {r.opening.publishedAt.slice(0,10)}</a></p>}
 {r.award&&<p>{r.award.own?"Wartość wyboru tego wykonawcy":"Wartość zapisanego wyboru (nie przypisujemy temu wykonawcy)"}: <strong>{pln(r.award.gross)} brutto</strong> · <a href={r.award.url} target="_blank" rel="noreferrer">Wybór {r.award.publishedAt.slice(0,10)}</a></p>}
 {r.cancellation&&<p><a href={r.cancellation.url} target="_blank" rel="noreferrer">Unieważnienie {r.cancellation.publishedAt.slice(0,10)}</a></p>}
 {r.issues.map((v,i)=><small key={i}>{v}</small>)}{r.outcome==="scope_unknown"&&<p>Nie potwierdzono porównywalności całego zamówienia z otwarciem i wyborem; nie zaliczamy przegranej.</p>}
 <button type="button" className={styles.button} onClick={()=>props.onSelect(r.caseId)}>Otwórz postępowanie</button></article>)}
 {result.rows.length>8&&<div className={styles.actions}><button type="button" className={styles.button} disabled={!page} onClick={()=>setPage(page-1)}>← Wyniki</button><span>{page+1}/{Math.ceil(result.rows.length/8)}</span><button type="button" className={styles.button} disabled={(page+1)*8>=result.rows.length} onClick={()=>setPage(page+1)}>Wyniki →</button></div>}</div>}</>}
 </section>;
}
