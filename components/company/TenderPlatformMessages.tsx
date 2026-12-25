"use client";
import {useEffect,useState} from "react";
import {PLATFORM_MESSAGE_HEADER_LIMIT,PLATFORM_MESSAGE_TYPES,messageIdFromHeaders,normalizeMessageId,platformCaseIdentity,platformMessageDigest,receivedWarsaw,reviewPlatformMessage,type PlatformMessage,type PlatformMessageCase,type PlatformMessageType} from "@/lib/tenders/platform-messages";
import styles from "./TenderLoop.module.css";

type Row={id:string;createdAt:string;reference:string;type:PlatformMessageType;receivedAt:string;verification:"manual_unverified"};
type History={rows:Row[];partial:boolean;invalid:number};
const fmt=(value:string)=>new Date(value).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
export default function TenderPlatformMessages({workspaceId,tender,canWrite}:{workspaceId:string;tender:PlatformMessageCase;canWrite:boolean}){
 const identity=platformCaseIdentity(tender);
 const [open,setOpen]=useState(false),[history,setHistory]=useState<History|null>(null),[error,setError]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0);
 const [messageId,setMessageId]=useState(""),[reference,setReference]=useState(""),[sourceUrl,setSourceUrl]=useState(""),[type,setType]=useState<PlatformMessageType>("clarification"),[received,setReceived]=useState(""),[confirmed,setConfirmed]=useState(false),[preview,setPreview]=useState<PlatformMessage|null>(null);
 const endpoint="/api/company/tenders/platform-messages",url=endpoint+"?workspaceId="+encodeURIComponent(workspaceId)+"&tenderId="+encodeURIComponent(tender.id);
 function changed(){setPreview(null);setConfirmed(false);setError("");setStatus("");}
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  fetch(url,{cache:"no-store",signal:controller.signal}).then(async r=>{const b=await r.json();if(!r.ok||!Array.isArray(b.rows))throw Error(b.error??"Błąd odczytu.");if(!controller.signal.aborted)setHistory(b);}).catch(e=>{if(!controller.signal.aborted){setHistory(null);setError(e instanceof Error?e.message:"Błąd odczytu.");}});
  return()=>controller.abort();
 },[open,url,retry]);
 async function importHeader(file:File|undefined){
  if(!file||busy)return;changed();setMessageId("");setBusy(true);
  try{
   if(!/\.eml$/i.test(file.name))throw Error("Wybierz zapisany plik .eml.");
   const raw=await file.slice(0,PLATFORM_MESSAGE_HEADER_LIMIT).text(),id=messageIdFromHeaders(raw);
   if(!id)throw Error("Brak pojedynczego poprawnego Message-ID w pierwszych 64 KiB nagłówka. Wklej identyfikator ręcznie.");
   setMessageId(id);setStatus("Odczytano lokalnie identyfikator, bez wysyłania pliku.");
  }catch(e){setError(e instanceof Error?e.message:"Błąd odczytu nagłówka.");}finally{setBusy(false);}
 }
 async function review(){
  if(!canWrite||busy)return;setBusy(true);setError("");setPreview(null);
  try{const id=normalizeMessageId(messageId),at=receivedWarsaw(received);
   if(!id||!at)throw Error("Sprawdź Message-ID i godzinę odbioru (czas warszawski, bez niejednoznacznej godziny zmiany czasu).");
   const digest=await platformMessageDigest(workspaceId,id);
   const p=reviewPlatformMessage({reference,sourceUrl,type,receivedAt:at,digest,confirmed},tender);
   if(!p)throw Error("Numer i publiczny adres muszą dokładnie odpowiadać tej sprawie; potwierdź komunikat i datę.");
   setPreview(p);
  }catch(e){setError(e instanceof Error?e.message:"Błąd podglądu.");}finally{setBusy(false);}
 }
 async function save(){
  if(!canWrite||!preview||busy)return;setBusy(true);setError("");
  try{
   const {verification:_verification,...message}=preview;void _verification;
   const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,tenderId:tender.id,message:{...message,confirmed:true}})});
   const b=await r.json();if(!r.ok||b.saved!==true)throw Error(b.error??"Błąd zapisu.");
   setMessageId("");setReference("");setSourceUrl("");setReceived("");setConfirmed(false);setPreview(null);
   setStatus(b.duplicate?"To powiadomienie jest już zapisane. Nie utworzono duplikatu.":"Zapisano ręczne powiadomienie do weryfikacji. Nie zmieniono etapu, terminu ani wyceny.");
   setRetry(n=>n+1);
  }catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");setPreview(null);}finally{setBusy(false);}
 }
 return <details className={styles.panel} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><strong>Powiadomienia z platform · Gmail (import ręczny)</strong>{history&&" · "+history.rows.length+(history.partial?"+":"")}</summary>
  <div className={styles.stack} style={{minWidth:0,maxWidth:"100%"}}>
   <p className={styles.notice}>Połączenie Gmail z Octopusem nie jest aktywne. Tu zapisujesz wyłącznie ręcznie wybrane metadane komunikatu dotyczącego tej sprawy. Nie pobieramy poczty, nie wysyłamy treści wiadomości ani załączników. Sam komunikat nie potwierdza zmiany ani rozstrzygnięcia.</p>
   {canWrite&&identity.reference&&identity.sourceUrl?<form className={styles.stack} onSubmit={e=>{e.preventDefault();void review();}}>
    <fieldset disabled={busy} className={styles.stack} style={{border:0,padding:0,margin:0,minWidth:0,maxWidth:"100%"}}>
     <p className={styles.muted} style={{overflowWrap:"anywhere"}}>Sprawa: <strong>{identity.reference}</strong> · {identity.sourceUrl}. Wklej numer z komunikatu i czysty publiczny adres tej karty, bez indywidualnych parametrów z maila.</p>
     <label className={styles.field} style={{minWidth:0}}>Opcjonalnie plik .eml (lokalny nagłówek)<input style={{width:"100%",minWidth:0}} type="file" accept=".eml,message/rfc822" onChange={e=>{const file=e.target.files?.[0];e.target.value="";void importHeader(file);}}/></label>
     <label className={styles.field}>Message-ID (Gmail → Pokaż oryginał)<input required maxLength={512} value={messageId} onChange={e=>{changed();setMessageId(e.target.value);}} placeholder="&lt;identyfikator@domena&gt;"/></label>
     <p className={styles.muted}>Identyfikator jest haszowany w przeglądarce do deduplikacji; zapis nie zawiera surowego ID, nadawcy, odbiorcy ani treści. Import .eml czyta maksymalnie pierwsze 64 KiB lokalnie, wyłącznie nagłówek Message-ID.</p>
     <label className={styles.field}>Numer postępowania z powiadomienia<input value={reference} required maxLength={250} onChange={e=>{changed();setReference(e.target.value);}}/></label>
     <label className={styles.field}>Publiczny adres karty<input type="url" required maxLength={500} value={sourceUrl} onChange={e=>{changed();setSourceUrl(e.target.value);}}/></label>
     <label className={styles.field}>Rodzaj komunikatu (według użytkownika)<select value={type} onChange={e=>{changed();setType(e.target.value as PlatformMessageType);}}>{Object.entries(PLATFORM_MESSAGE_TYPES).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
     <label className={styles.field}>Otrzymano (czas polski)<input type="datetime-local" value={received} required onChange={e=>{changed();setReceived(e.target.value);}}/></label>
     <label className={styles.check}><input type="checkbox" required checked={confirmed} onChange={e=>{setConfirmed(e.target.checked);setPreview(null);}}/>Sprawdziłem, że komunikat z dedykowanej poczty przetargowej dotyczy dokładnie tej karty. Zgadzam się zapisać powyższe metadane w firmowej teczce, bez treści i bez uznawania komunikatu za dowód.</label>
     <button className={styles.button} disabled={!confirmed||busy}>Sprawdź dane przed zapisem</button>
    </fieldset>
   </form>:canWrite?<p className={styles.muted}>Brak dokładnego numeru lub czystego publicznego adresu karty w rejestrze. Najpierw zweryfikuj dane sprawy.</p>:null}
   {preview&&<section className={styles.listItem} style={{minWidth:0,overflowWrap:"anywhere"}}><h3>Podgląd wspólnego zapisu</h3><b>{PLATFORM_MESSAGE_TYPES[preview.type]} · {preview.reference}</b><p>Otrzymano wg użytkownika: {fmt(preview.receivedAt)}. Wymaga sprawdzenia dokumentu źródłowego.</p><button type="button" className={styles.primary} onClick={()=>void save()} disabled={busy}>Potwierdź zapis metadanych</button></section>}
   {status&&<p role="status">{status}</p>}{error&&<p role="alert">{error} <button type="button" className={styles.button} onClick={()=>setRetry(n=>n+1)}>Odśwież rejestr</button></p>}
   {open&&!history&&!error&&<p role="status">Odczytuję rejestr…</p>}
   {history&&<><h3>Zarejestrowane powiadomienia</h3>
    {history.partial&&<p className={styles.muted}>Pokazano ostatnie 50 wpisów; historia jest częściowa.</p>}{history.invalid>0&&<p role="alert">Pominięto {history.invalid} nieprawidłowych wpisów.</p>}
    {history.rows.length===0&&<p className={styles.muted}>Brak zapisanych komunikatów. Nie oznacza braku poczty.</p>}
    {history.rows.map(r=><article key={r.id} className={styles.listItem} style={{minWidth:0,overflowWrap:"anywhere"}}><b>{PLATFORM_MESSAGE_TYPES[r.type]} · {r.reference}</b><p>Otrzymano wg użytkownika: {fmt(r.receivedAt)} · zapisano: {fmt(r.createdAt)}</p><span className={styles.muted}>Niezweryfikowane powiadomienie. Odczytaj rzeczywisty dokument w źródle sprawy.</span></article>)}
   </>}
  </div>
 </details>;
}
