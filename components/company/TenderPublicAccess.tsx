"use client";
import {useEffect,useRef,useState} from "react";
import {PUBLIC_ACCESS_ENDPOINT,publicId,publicNotice,type PublicSelection} from "@/lib/tenders/public-access";
import styles from "./TenderLoop.module.css";

type PublicToken={id:string;createdAt:string;expiresAt:string;revokedAt:string|null;used:number;notices:string[]};
type Index={records:PublicSelection[];limited:boolean;tokens:PublicToken[]};
const endpoint="/api/company/tenders/public-access";
export default function TenderPublicAccess({workspaceId}:{workspaceId:string}){
 const [open,setOpen]=useState(false),[data,setData]=useState<Index|null>(null),[selection,setSelection]=useState<string[]>([]),[hours,setHours]=useState(1),[confirmed,setConfirmed]=useState(false),[secret,setSecret]=useState<string|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const visible=useRef(false),request=useRef(false);
 const [now,setNow]=useState(()=>Date.now());
 useEffect(()=>{if(!open)return;const timer=window.setInterval(()=>setNow(Date.now()),30000);return()=>window.clearInterval(timer);},[open]);
 useEffect(()=>{if(!open)return;const controller=new AbortController();fetch(endpoint+"?workspaceId="+encodeURIComponent(workspaceId),{signal:controller.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error??"Nie można odczytać rejestru.");if(!Array.isArray(b.records)||!Array.isArray(b.tokens)||typeof b.limited!=="boolean")throw Error("Nieprawidłowy rejestr.");
 const records:PublicSelection[]=b.records.flatMap((x:PublicSelection)=>{const record=publicNotice(x?.record);return publicId(x?.id)&&record?[{id:x.id,record}]:[];});
 if(records.length!==b.records.length)throw Error("Nieprawidłowe publiczne rekordy.");
 if(!controller.signal.aborted){setData({records,limited:b.limited,tokens:b.tokens});setNow(Date.now());setSelection([]);setConfirmed(false);setError("");}
 }).catch(e=>{if(!controller.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Nie można odczytać rejestru.");}});return()=>controller.abort();},[open,workspaceId,reload]);
 const picked=data?.records.filter(x=>selection.includes(x.id))??[];
 function toggle(id:string){setSelection(v=>v.includes(id)?v.filter(x=>x!==id):v.length<5?[...v,id]:v);setConfirmed(false);}
 async function write(body:unknown,issue:boolean){
  if(request.current)return;request.current=true;setBusy(true);setError("");setSecret(null);
  try{const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});const b=await r.json();if(!r.ok)throw Error(b.error??"Operacja niedostępna.");
   if(issue&&(!publicId(b.id)||typeof b.token!=="string"||!/^tlp_[A-Za-z0-9_-]{43}$/.test(b.token)))throw Error("Nie można potwierdzić wydania tokenu. Odśwież rejestr.");
   if(visible.current){if(issue)setSecret(b.token);setSelection([]);setConfirmed(false);setReload(n=>n+1);}
  }catch(e){if(visible.current)setError(e instanceof Error?e.message:"Operacja niedostępna.");}
  finally{request.current=false;setBusy(false);}
 }
 return <details className={styles.documentSemanticPanel} onToggle={e=>{visible.current=e.currentTarget.open;setOpen(visible.current);if(!visible.current){setSecret(null);setSelection([]);setConfirmed(false);setData(null);setError("");}}}>
  <summary><strong>API publicznych ogłoszeń dla asystentów</strong> · ograniczony odczyt</summary>
  <p className={styles.muted}>Dla właściciela lub administratora. Wybierz 1–5 oryginalnych, zweryfikowanych ogłoszeń BZP/TED. Udostępniane są wyłącznie numer i tytuł publicznego ogłoszenia, data publikacji, źródło i oficjalny adres. Bez terminów edytowanych, kosztorysów, decyzji, dokumentów, identyfikatorów wewnętrznych ani danych użytkowników. Zmiana źródła lub niezgodność blokuje cały dostęp.</p>
  {error&&<p role="alert" className={styles.notice}>{error} <button type="button" className={styles.button} disabled={busy} onClick={()=>{setSecret(null);setData(null);setReload(n=>n+1);}}>Odśwież</button></p>}
  {open&&!data&&!error&&<p role="status">Wczytuję zweryfikowane ogłoszenia…</p>}
  {data&&<>
   <p className={styles.muted}>{data.records.length} dostępnych wśród maks. 100 najnowszych kart. {data.limited?"Starsze karty nie są w tym podglądzie. ":""}Ogłoszenia zmienione, ręczne lub bez potwierdzonego źródła są wykluczone.</p>
   <div className={styles.publicAccessChoices}>{data.records.map(x=><label key={x.id} className={styles.listItem} style={{display:"flex",gap:10,alignItems:"flex-start",overflowWrap:"anywhere"}}><input type="checkbox" checked={selection.includes(x.id)} onChange={()=>toggle(x.id)} disabled={busy||!selection.includes(x.id)&&selection.length>=5}/><span><strong>{x.record.title}</strong><br/><small>{x.record.noticeNumber} · {x.record.publishedAt.slice(0,10)} · {x.record.source.toUpperCase()}</small></span></label>)}</div>
   {picked.length>0&&<div className={styles.listItem} style={{overflowWrap:"anywhere"}}>
    <h4>Jawny podgląd danych do odczytu ({picked.length}/5)</h4>
    {picked.map(({id,record})=><p key={id}><strong>{record.title}</strong><br/>{record.noticeNumber} · {record.source.toUpperCase()} · {record.publishedAt}<br/><a href={record.officialUrl} target="_blank" rel="noreferrer">{record.officialUrl}</a></p>)}
    <label className={styles.field}>Ważność tokenu<select value={hours} onChange={e=>{setHours(Number(e.target.value));setConfirmed(false);}} disabled={busy}><option value={1}>1 godzina</option><option value={4}>4 godziny</option><option value={24}>24 godziny</option></select></label>
    <p className={styles.muted}>Do 20 odczytów, 5 na minutę, wspólny limit ochronny 60/min. Maksimum 5 aktywnych tokenów i 20 wystawień na dobę. Samo wystawienie nie przekazuje tokenu żadnej usłudze.</p>
    <label style={{display:"flex",gap:8,alignItems:"flex-start"}}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy}/>Potwierdzam udostępnienie dokładnie pokazanych publicznych rekordów posiadaczowi tokenu.</label>
    <button className={styles.primary} type="button" disabled={!confirmed||busy} onClick={()=>void write({workspaceId,action:"issue",hours,confirmed:true,selection:picked},true)}>Wydaj token ograniczonego odczytu</button>
   </div>}
  </>}
  {secret&&<div className={styles.listItem} style={{overflowWrap:"anywhere"}} role="status"><h4>Token wyświetlany tylko teraz</h4><p>Przekazuj wyłącznie zaufanemu narzędziu, jeżeli świadomie chcesz udostępnić wybrane dane. Nigdy nie wklejaj do adresu URL, dokumentu ani logów. Po zamknięciu nie można odzyskać sekretu.</p><code style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{secret}</code><p>GET <code>{PUBLIC_ACCESS_ENDPOINT}</code><br/>Nagłówek <code>Authorization: Bearer &lt;token&gt;</code></p><button className={styles.button} type="button" onClick={()=>setSecret(null)}>Ukryj token bezpowrotnie</button></div>}
  {data&&<div><h4>Wydane tokeny (ostatnie 50, bez sekretów)</h4>{data.tokens.length===0&&<p className={styles.muted}>Brak wydanych tokenów.</p>}{data.tokens.map(t=>{const expired=Date.parse(t.expiresAt)<=now,state=t.revokedAt?"Odwołany":expired?"Wygasły":t.used>=20?"Wyczerpany":"Ważność czasowa / limit OK";return <div className={styles.listItem} key={t.id} style={{overflowWrap:"anywhere"}}><strong>{state}</strong> · {t.used}/20 odczytów<br/><small>{t.notices.join(", ")} · do {new Date(t.expiresAt).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"})}</small>{!t.revokedAt&&!expired&&<div className={styles.actions}><button type="button" className={styles.button} disabled={busy} onClick={()=>void write({workspaceId,action:"revoke",id:t.id},false)}>Odwołaj token</button></div>}</div>;})}</div>}
 </details>;
}
