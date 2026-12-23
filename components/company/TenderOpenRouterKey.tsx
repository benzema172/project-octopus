"use client";
import {useRef,useState} from "react";
import styles from "./TenderLoop.module.css";
type Status={configured:boolean;source:"workspace"|"scoped-env"|"none";updatedAt:string|null};
type Verification={verified:boolean;dailyLimit:number|null;dailyRemaining:number|null;checkedAt:string};
export default function TenderOpenRouterKey({workspaceId,disabled,onChange}:{workspaceId:string;disabled:boolean;onChange:()=>void}){
 const [status,setStatus]=useState<Status|null>(null),[verification,setVerification]=useState<Verification|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[free,setFree]=useState(false),[confirm,setConfirm]=useState(false);
 const key=useRef<HTMLInputElement>(null);
 const url="/api/company/tenders/free-ai/key?workspaceId="+encodeURIComponent(workspaceId);
 async function request(method:"GET"|"POST"|"DELETE",data?:Record<string,unknown>){
  setBusy(true);setError("");setVerification(null);
  try{
   const res=await fetch(url,{method,cache:"no-store",...(data?{headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{})});
   const result=await res.json();if(!res.ok)throw new Error(typeof result.error==="string"?result.error:"Operacja niepotwierdzona.");
   if(method==="GET")setStatus(result as Status);else if(result.status)setStatus(result.status);
   if(result.verification)setVerification(result.verification);
   if(data?.action==="connect"||method==="DELETE")onChange();
  }catch(e){setError(e instanceof Error?e.message:"Operacja niepotwierdzona.");}
  finally{setBusy(false);if(key.current)key.current.value="";setFree(false);setConfirm(false);}
 }
 return <details className={styles.panel}><summary>Połącz klucz OpenRouter</summary><div className={styles.stack}>
  <p>Utwórz własny zwykły klucz na <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer">stronie OpenRouter</a> (osobne konto Free, bez płatności i bez kluczy BYOK). Wklej go tutaj, nie w czacie. Klucz będzie zaszyfrowany w skarbcu wyłącznie tej firmy; nie wraca do przeglądarki. Sprawdzenie klucza nie wysyła zapytania do AI.</p>
  <button type="button" className={styles.button} disabled={disabled||busy} onClick={()=>void request("GET")}>Sprawdź połączenie firmy</button>
  {status&&<p role="status">{status.configured?(status.source==="scoped-env"?"Połączony klucz serwera tylko dla tej firmy":"Połączony klucz tej firmy"):"Nie połączono klucza."} {status.updatedAt?new Date(status.updatedAt).toLocaleString("pl-PL"):""}</p>}
  <form autoComplete="off" className={styles.stack} onSubmit={e=>{e.preventDefault();const secret=key.current?.value??"";if(key.current)key.current.value="";void request("POST",{action:"connect",key:secret,dedicatedFreeAccount:free});}}>
   <label>Pełny klucz OpenRouter<input ref={key} type="password" autoComplete="new-password" spellCheck={false} minLength={41} maxLength={169} required disabled={disabled||busy}/></label>
   <label><input type="checkbox" checked={free} disabled={disabled||busy} onChange={e=>setFree(e.target.checked)}/> Potwierdzam osobne konto Free, bez podłączonych kluczy zewnętrznych (BYOK). Nie dodam płatności ani BYOK do tego konta.</label>
   <button className={styles.primary} type="submit" disabled={disabled||busy||!free}>{status?.configured?"Zmień / obróć klucz":"Połącz i zweryfikuj klucz"}</button>
  </form>
  {status?.configured&&<><button type="button" className={styles.button} disabled={disabled||busy} onClick={()=>void request("POST",{action:"verify"})}>Zweryfikuj bieżący klucz (tylko metadane)</button>
   <label><input type="checkbox" checked={confirm} disabled={disabled||busy} onChange={e=>setConfirm(e.target.checked)}/> Potwierdzam odłączenie klucza tej firmy.</label>
   <button type="button" className={styles.button} disabled={disabled||busy||!confirm} onClick={()=>void request("DELETE",{confirm:true})}>Odłącz klucz</button>
   <small>Odłączenie z aplikacji nie unieważnia klucza u dostawcy. Jeśli chcesz go całkowicie wycofać, usuń go również w OpenRouter.</small></>}
  {verification&&<p role="status">Potwierdzono zwykły klucz planu Free, bez wykazanego zużycia BYOK. {verification.dailyRemaining!==null&&verification.dailyLimit!==null?`Pozostaje ${verification.dailyRemaining}/${verification.dailyLimit} zapytań dziennie według dostawcy.`:"Brak potwierdzonego limitu dziennego."} Weryfikacja: {new Date(verification.checkedAt).toLocaleString("pl-PL")}.</p>}
  {error&&<p role="alert" className={styles.alert}>{error}</p>}
 </div></details>;
}
