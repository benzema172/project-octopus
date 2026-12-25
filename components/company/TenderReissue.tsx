"use client";
import {useEffect,useState} from "react";
import type {ReissueLink,ReissueSide} from "@/lib/tenders/reissue";
import {publicCaseLink} from "@/lib/tenders/platform-messages";
import styles from "./TenderLoop.module.css";

type Stored={id:string;detail:ReissueLink;created_at:string;stale:boolean};
type History={rows:Stored[];partial:boolean;hasPredecessor:boolean};
const labels:Record<string,string>={official_estimate:"Oficjalne oszacowanie",buyer_budget:"Budżet zamawiającego",manual_verified:"Wartość ręcznie potwierdzona",planned:"Plan zamówień",opening_budget:"Budżet z otwarcia"};
const fmt=(x:string)=>new Date(x).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
function hrefFor(url:string){try{const u=new URL(url);return u.protocol==="https:"&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function Link({url,title}:{url:string;title:string}){const href=hrefFor(url);return href?<a href={href} target="_blank" rel="noopener noreferrer">{title} ↗</a>:null;}
function Side({item,title,onSelect}:{item:ReissueSide;title:string;onSelect:(id:string)=>void}){
 return <article className={styles.listItem} style={{minWidth:0,overflowWrap:"anywhere"}}><small>{title}</small><h3>{item.reference}</h3><b>{item.title}</b><p>{item.source} · {item.externalId} · {fmt(item.publishedAt)}</p><p><Link url={item.publicUrl} title="Źródło postępowania"/></p>
 {item.amounts.length?item.amounts.map((v,i)=><p key={i}>{labels[v.label]??v.label}: <strong>{v.amount.toLocaleString("pl-PL",{style:"currency",currency:"PLN"})} {v.basis==="net"?"netto":"brutto"}</strong> · <Link url={v.sourceUrl} title="Źródło kwoty"/></p>):<p className={styles.muted}>Brak udokumentowanej kwoty w zapisie.</p>}
 <button type="button" className={styles.button} onClick={()=>onSelect(item.id)}>Otwórz sprawę</button></article>;
}
function Evidence({link,onSelect}:{link:ReissueLink;onSelect:(id:string)=>void}){
 return <div className={styles.stack} style={{minWidth:0,overflowWrap:"anywhere"}}><Side item={link.previous} title="Wcześniejsza sprawa" onSelect={onSelect}/><p>Unieważnienie: {fmt(link.cancellation.publishedAt)} · <Link url={link.cancellation.sourceUrl} title="Zapisane źródło unieważnienia"/></p><Side item={link.current} title="Ponowione postępowanie" onSelect={onSelect}/><blockquote style={{margin:0,overflowWrap:"anywhere"}}>{link.quote}</blockquote><Link url={link.sourceUrl} title="Źródło cytatu"/><p className={styles.muted}>Kwoty pochodzą z momentu powiązania; netto, brutto i plan nie są automatycznie porównywane ani sumowane.</p></div>;
}
export default function TenderReissue({workspaceId,tender,canWrite,onSelect}:{workspaceId:string;tender:{id:string;reference?:string|null;procedure_url?:string|null;source_url?:string|null};canWrite:boolean;onSelect:(id:string)=>void}){
 const ref=tender.reference??"",source=publicCaseLink(tender.procedure_url)||publicCaseLink(tender.source_url);
 const [open,setOpen]=useState(false),[history,setHistory]=useState<History|null>(null),[previousReference,setPrevious]=useState(""),[quote,setQuote]=useState(""),[confirmed,setConfirmed]=useState(false),[preview,setPreview]=useState<{review:ReissueLink;digest:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[retry,setRetry]=useState(0);
 const endpoint="/api/company/tenders/reissue",url=endpoint+"?"+new URLSearchParams({workspaceId,tenderId:tender.id});
 useEffect(()=>{if(!open)return;const ctrl=new AbortController();fetch(url,{signal:ctrl.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok||!Array.isArray(b.rows))throw Error(b.error??"Błąd odczytu.");if(!ctrl.signal.aborted)setHistory(b);}).catch(e=>{if(!ctrl.signal.aborted)setError(e.message);});return()=>ctrl.abort();},[open,url,retry]);
 function change(){setPreview(null);setConfirmed(false);setError("");setStatus("");}
 async function send(save:boolean){if(busy||!confirmed||save&&!preview)return;setBusy(true);setError("");
 try{const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,tenderId:tender.id,action:save?"save":"review",previousReference,currentReference:ref,quote,sourceUrl:source,confirmed,...(save&&{digest:preview!.digest})})});const b=await r.json();if(!r.ok)throw Error(b.error??"Błąd zapisu.");
 if(save){if(b.saved!==true)throw Error("Brak potwierdzenia zapisu.");setPreview(null);setConfirmed(false);setPrevious("");setQuote("");setStatus(b.duplicate?"Powiązanie już zapisane.":"Powiązano historię; obie sprawy pozostały niezależne.");setRetry(n=>n+1);}else{if(!b.review||!b.digest)throw Error("Nieprawidłowy podgląd.");setPreview(b);}
 }catch(e){setPreview(null);setError(e instanceof Error?e.message:"Błąd.");}finally{setBusy(false);}}
 return <details className={styles.panel} onToggle={e=>setOpen(e.currentTarget.open)}><summary><strong>Historia ponowionych postępowań</strong></summary><div className={styles.stack} style={{minWidth:0,maxWidth:"100%"}}>
 <p className={styles.notice}>Połącz dwa oddzielne rekordy tylko na podstawie zapisanego unieważnienia i jednoznacznego cytatu nowego ogłoszenia. Nie zmieniamy etapów, ofert ani kosztorysów. Podobny tytuł nie jest dowodem.</p>
 {canWrite&&ref&&source&&history&&!history.hasPredecessor&&<form className={styles.stack} onSubmit={e=>{e.preventDefault();void send(false);}}><fieldset disabled={busy} className={styles.stack} style={{border:0,padding:0,margin:0,minWidth:0}}>
 <label className={styles.field}>Dokładny numer poprzedniej sprawy<input required maxLength={250} value={previousReference} onChange={e=>{change();setPrevious(e.target.value);}}/></label>
 <p className={styles.muted} style={{overflowWrap:"anywhere"}}>Nowa sygnatura: {ref} · <Link url={source} title="Otwórz publiczną kartę"/></p>
 <label className={styles.field}>Cytat z nowej karty: jawne ponowienie i oba numery (jedna linia)<textarea required maxLength={1200} value={quote} onChange={e=>{change();setQuote(e.target.value);}}/></label>
 <label className={styles.check}><input type="checkbox" required checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setPreview(null);}}/>Sprawdziłem opublikowane źródło, oba numery spraw oraz to, że ponowiono poprzednie zamówienie.</label>
 <button className={styles.button} disabled={busy||!confirmed}>Sprawdź powiązanie i kwoty</button></fieldset></form>}
 {canWrite&&(!ref||!source)&&<p className={styles.muted}>Brakuje dokładnego numeru lub czystego publicznego adresu nowej karty.</p>}
 {preview&&<section className={styles.listItem}><h3>Podgląd przed zapisem</h3><Evidence link={preview.review} onSelect={onSelect}/><button type="button" className={styles.primary} onClick={()=>void send(true)} disabled={busy}>Potwierdź powiązanie</button></section>}
 {status&&<p role="status">{status}</p>}{error&&<p role="alert">{error} <button type="button" className={styles.button} onClick={()=>setRetry(n=>n+1)}>Odśwież</button></p>}
 {open&&!history&&!error&&<p role="status">Odczytuję historię…</p>}
 {history&&<>{history.partial&&<p className={styles.muted}>Podgląd częściowy; wymagane ponowne sprawdzenie źródeł.</p>}{!history.rows.length&&<p className={styles.muted}>Brak zapisanych powiązań; nie oznacza braku ponowionych postępowań.</p>}
 {history.rows.map(r=><section className={styles.listItem} key={r.id}><p className={styles.muted}>{r.stale?"Dane zmienione lub unieważnienie niejednoznaczne — wymaga ponownego sprawdzenia.":"Ręcznie zweryfikowane powiązanie · zapis historyczny"} · {fmt(r.created_at)}</p><Evidence link={r.detail} onSelect={onSelect}/></section>)}</>}
 </div></details>;
}
