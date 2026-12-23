"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {BZP_PROVINCES,REGIONAL_WINDOWS,type BzpProvince,type RegionalWindow} from "@/lib/tenders/bzp-regions";
import {ROTATION_CADENCES,type RotationCadence,type RotationSettings} from "@/lib/tenders/regional-rotation";
import {parseRotationRead,rotationValidation,rotationDate,rotationBounds,rotationScope,rotationRunLabel,type RotationRead} from "./tender-rotation-view";
import styles from "./TenderRotationSettings.module.css";
type Props={workspaceId:string;areaLabel:string;canEdit:boolean;busy?:boolean;refreshToken?:number};
const setChoice=<T,>(values:T[],value:T,checked:boolean)=>checked?[...values,value]:values.filter(item=>item!==value);
export default function TenderRotationSettings({workspaceId,areaLabel,canEdit,busy=false,refreshToken=0}:Props){
 const [snapshot,setSnapshot]=useState<RotationRead|null>(null);
 const [draft,setDraft]=useState<RotationSettings|null>(null);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [saving,setSaving]=useState(false);
 const [refresh,setRefresh]=useState(0);
 const saveGeneration=useRef(0);
 const savingRef=useRef(false);
 useEffect(()=>{
   const controller=new AbortController(),generation=saveGeneration.current;
   fetch(`/api/company/tenders?workspaceId=${encodeURIComponent(workspaceId)}&format=rotation`,{cache:"no-store",signal:controller.signal}).then(async response=>{
     const json=await response.json().catch(()=>null);
     if(!response.ok)throw new Error(json?.error??"Nie udało się odczytać rotacji.");
     if(!controller.signal.aborted&&!savingRef.current&&generation===saveGeneration.current){setSnapshot(parseRotationRead(json?.rotation));setError("");}
   }).catch(err=>{if(!controller.signal.aborted&&!savingRef.current&&generation===saveGeneration.current)setError(err instanceof Error?err.message:"Nie udało się odczytać rotacji.");});
   return()=>controller.abort();
 },[workspaceId,refreshToken,refresh]);
 const current=draft??snapshot?.settings;
 const edit=(patch:Partial<RotationSettings>)=>{
   if(!canEdit||busy||saving||!current)return;
   setNotice("");setError("");setDraft({...current,...patch});
 };
 const validation=current?rotationValidation(current,snapshot?.scannerReady??false):null;
 const changed=!!draft&&JSON.stringify(draft)!==JSON.stringify(snapshot?.settings);
 const blocked=busy||saving||!canEdit;
 const save=async(event:FormEvent<HTMLFormElement>)=>{
   event.preventDefault();
   if(blocked||!current||!changed||validation)return;
   const generation=++saveGeneration.current;
   savingRef.current=true;setSaving(true);setError("");setNotice("");
   try{
     const response=await fetch("/api/company/tenders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,action:"rotationSettings",rotation:current})});
     const json=await response.json().catch(()=>null);
     if(!response.ok)throw new Error(json?.error??"Nie udało się zapisać ustawień.");
     const saved=parseRotationRead(json?.rotation);
     if(generation!==saveGeneration.current)return;
     setSnapshot(saved);setDraft(null);setNotice("Zapisano ustawienia. Sam zapis nie uruchamia skanu ani dodatkowego harmonogramu.");
   }catch(err){if(generation===saveGeneration.current)setError(err instanceof Error?err.message:"Nie udało się zapisać ustawień.");}
   finally{if(generation===saveGeneration.current){savingRef.current=false;setSaving(false);}}
 };
 const saved=snapshot?.settings;
 return <details className={styles.panel} aria-label="Rotacja historyczna BZP">
   <summary className={styles.summary}><span><b>Rotacja historyczna BZP (opcjonalna)</b><small>Oddzielny harmonogram niepotwierdzony · domyślnie wyłączona</small></span><strong data-tone={saved?.enabled?snapshot?.effectiveEnabled?"warning":"error":"neutral"}>{saved?saved.enabled?snapshot?.effectiveEnabled?"Włączona w profilu":"Wstrzymana":"OFF":"Stan niepotwierdzony"}</strong></summary>
   <div className={styles.heading}><div><small>UZUPEŁNIANIE BZP · OPCJONALNE</small><h2>Rotacja historyczna do 60 dni</h2><p>Osobna konfiguracja. Codzienny skan ogólnopolski o 20:00 pozostaje bez zmian.</p></div><button type="button" className={styles.button} disabled={saving} onClick={()=>setRefresh(value=>value+1)}>Odśwież stan</button></div>
   <div className={styles.warning}><b>Harmonogram uzupełniający nie został zainstalowany przez ten moduł.</b><span>Nie potwierdzono jego uruchomienia. Samo zapisanie ustawień lub włączenie rotacji nie uruchomi skanu; potrzebna jest osobna, zweryfikowana instalacja harmonogramu przez operatora.</span></div>
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   {notice&&<p role="status" className={styles.notice}>{notice}</p>}
   {!snapshot&&!error&&<p role="status">Wczytuję zapisany stan rotacji…</p>}
   {snapshot&&current&&<>
     <div className={styles.metrics}>
       <div><small>Zapisana rotacja</small><strong data-tone={!saved?.enabled?"neutral":snapshot.effectiveEnabled?"warning":"error"}>{!saved?.enabled?"Wyłączona":snapshot.effectiveEnabled?"Włączona w profilu":"Wstrzymana – skaner/BZP"}</strong><span>Nie oznacza instalacji harmonogramu.</span></div>
       <div><small>Następny możliwy zakres (prognoza)</small><strong>{snapshot.nextPlanned?rotationDate(snapshot.nextPlanned.day)+" · "+String(snapshot.hourWarsaw).padStart(2,"0")+":00–"+String(snapshot.hourWarsaw).padStart(2,"0")+":59":"Brak planu"}</strong><span>{snapshot.nextPlanned?rotationScope(snapshot.nextPlanned.province,snapshot.nextPlanned.window):"Rotacja wyłączona, wstrzymana lub brak dostępnego zakresu."}</span></div>
       <div><small>Ostatnia rezerwacja dispatch</small><strong>{snapshot.lastDispatch?rotationDate(snapshot.lastDispatch.dispatch_day):"Brak rezerwacji"}</strong><span>{snapshot.lastDispatch?rotationScope(snapshot.lastDispatch.province,snapshot.lastDispatch.window_id):"Nie rejestrowano wysyłki automatycznej."}</span>{snapshot.lastDispatch&&<span className={styles.badge} data-tone={rotationRunLabel(snapshot.lastDispatch.scan_status,true).tone}>{rotationRunLabel(snapshot.lastDispatch.scan_status,true).label}</span>}</div>
     </div>
     {snapshot.lastDispatch&&<p className={styles.muted}>Rezerwacja: {rotationDate(snapshot.lastDispatch.created_at)} · faktyczny start: {rotationDate(snapshot.lastDispatch.scan_started)} · zakończenie: {rotationDate(snapshot.lastDispatch.scan_finished)}. Rezerwacja nie potwierdza pobrania ogłoszeń.</p>}
     <p className={styles.muted}>Globalnie najwyżej jedna rezerwacja automatyczna dziennie — łącznie dla wszystkich przestrzeni. Plan jest prognozą, zależną od wspólnej kolejki, przerw i faktycznie zainstalowanego harmonogramu.</p>
     {!canEdit&&<p className={styles.notice}>Tylko administrator przestrzeni może zmienić te ustawienia.</p>}
     {!snapshot.scannerReady&&<p className={styles.notice}>Główny skaner lub źródło BZP jest wyłączone. Rotacja nie może działać. Zapisany wybór można wyłączyć.</p>}
     <form className={styles.form} onSubmit={save}>
       <label className={styles.toggle}><input type="checkbox" checked={current.enabled} disabled={blocked||!snapshot.scannerReady&&!current.enabled} onChange={event=>edit({enabled:event.target.checked})}/><span><b>Włącz rotację w profilu</b><small>Wymaga świadomego zapisu i oddzielnego harmonogramu operatora.</small></span></label>
       <fieldset disabled={blocked}><legend>Województwa siedziby zamawiającego ({current.provinces.length}/4)</legend><p className={styles.muted}>Nie oznaczają miejsca robót ani automatycznego zakwalifikowania przetargu do promienia.</p>
         {areaLabel.toLocaleLowerCase("pl").includes("wągrow")&&<button type="button" className={styles.button} onClick={()=>edit({provinces:["PL30","PL04"]})}>Zaproponuj wielkopolskie + kujawsko-pomorskie</button>}
         <div className={styles.options}>{Object.entries(BZP_PROVINCES).map(([code,label])=>{const province=code as BzpProvince,checked=current.provinces.includes(province);return <label key={code}><input type="checkbox" checked={checked} disabled={blocked||!checked&&current.provinces.length>=4} onChange={event=>edit({provinces:setChoice(current.provinces,province,event.target.checked)})}/>{label}</label>})}</div>
       </fieldset>
       <fieldset disabled={blocked}><legend>Wiek publikacji ({current.windows.length}/6)</legend><div className={styles.options}>{Object.entries(REGIONAL_WINDOWS).map(([code,window])=>{const id=code as RegionalWindow;return <label key={code}><input type="checkbox" checked={current.windows.includes(id)} onChange={event=>edit({windows:setChoice(current.windows,id,event.target.checked)})}/>{window.label}</label>})}</div></fieldset>
       <label className={styles.field}>Minimalny odstęp rezerwacji (dni kalendarzowe Warszawy)<select disabled={blocked} value={current.cadence_days} onChange={event=>edit({cadence_days:Number(event.target.value) as RotationCadence})}>{ROTATION_CADENCES.map(days=><option key={days} value={days}>{days===1?"Co najmniej dzień":`Co najmniej ${days} dni`}</option>)}</select></label>
       <p className={styles.muted}>Wybrano {current.provinces.length*current.windows.length} z maks. 24 kombinacji. Przy jednym zakresie na dzień pełny cykl może być znacznie dłuższy; przesuwające się okna publikacji nie gwarantują kompletnej kontroli 60 dni ani wszystkich platform.</p>
       {validation&&<p role="status" className={styles.error}>{validation}</p>}
       <div className={styles.actions}><button type="submit" className={styles.primary} disabled={blocked||!changed||!!validation}>{saving?"Zapisywanie…":"Zapisz ustawienia rotacji"}</button><button type="button" className={styles.button} disabled={blocked||!changed} onClick={()=>{setDraft(null);setError("");}}>Cofnij niezapisane zmiany</button>{changed&&<small>Zmiany oczekują na zapis.</small>}</div>
     </form>
     <div className={styles.coverage}><div className={styles.heading}><div><h3>Pokrycie zapisanych zakresów ({snapshot.coverage.length})</h3><p>Ostatnie rzeczywiste próby i przedziały publikacji; nie jest to liczba znalezionych przetargów.</p></div></div>
       {snapshot.coverage.length===0?<p className={styles.muted}>Brak zapisanych kombinacji województwo × przedział.</p>:<div className={styles.coverageRows}>{snapshot.coverage.map(row=>{
         const state=rotationRunLabel(row.status);
         return <article className={styles.coverageRow} key={row.province+":"+row.window_id}><div><b>{rotationScope(row.province,row.window_id)}</b><span className={styles.badge} data-tone={state.tone}>{state.label}</span></div><div><small>Ostatnia rzeczywista próba</small><span>{rotationDate(row.created_at)} · {rotationDate(row.finished_at)}</span><small>Publikacje: {rotationBounds(row.publication_from,row.publication_to)}</small></div><div><small>Ostatni pomyślny skan</small><span>{rotationDate(row.last_ok_finished_at)}</span><small>Publikacje: {rotationBounds(row.last_ok_from,row.last_ok_to)}</small></div></article>;
       })}</div>}
     </div>
     <p className={styles.muted}>Wyłączenie zatrzymuje przyszłe automatyczne rezerwacje. Nie anuluje skanu, który już został zarezerwowany albo wysłany.</p>
   </>}
 </details>;
}
