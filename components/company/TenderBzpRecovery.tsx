"use client";
import {useEffect,useState} from "react";
import styles from "./TenderLoop.module.css";
type Selected={number:string;day:string};
type Preview={facts?:{officialValue:number|null;plan:{ref:string;positions:string[];positionTitle?:string;positionsIncomplete:boolean}|null};original:{id:string;title:string;buyer:string;sourceUrl:string;historicalDeadline:string};revisions:{id:string;sourceUrl:string;before:string|null;after:string|null}[];effectiveDeadline:string;worksite:string;distanceKm:number;accuracyKm:number;parcel:{id:string}|null;digest:string;status:"ready"|"existing"|"deferred";existing:{id:string;status:string}[]};
const empty=():Selected=>({number:"",day:""});
const format=(value:string)=>new Date(value).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"});
export default function TenderBzpRecovery({workspaceId,onSelect,onSaved}:{workspaceId:string;onSelect:(id:string)=>void;onSaved:()=>void}){
 const [original,setOriginal]=useState<Selected>(empty),[changes,setChanges]=useState<Selected[]>([]),[parcelId,setParcelId]=useState(""),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState(""),[wait,setWait]=useState(0);
 useEffect(()=>{if(wait<=0)return;const t=window.setTimeout(()=>setWait(v=>Math.max(0,v-1)),1000);return ()=>window.clearTimeout(t);},[wait]);
 const endpoint="/api/company/tenders/bzp-recovery?"+new URLSearchParams({workspaceId});
 const changed=()=>{setPreview(null);setConfirmed(false);};
 function updateChange(i:number,value:Selected){setChanges(rows=>rows.map((r,j)=>i===j?value:r));changed();}
 async function request(action:"preview"|"admit"){
  if(busy||wait>0||action==="admit"&&(!confirmed||preview?.status!=="ready"))return;
  setBusy(true);setMessage("");if(action==="preview")changed();
  const started=Date.now();
  try{
   const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,selection:{original,changes,parcelId},...(action==="admit"?{digest:preview?.digest,confirmed}:{})})});
   const result=await response.json();
   if(response.status===429)setWait(Math.max(1,Number(response.headers.get("Retry-After"))||60));
   else setWait(Math.max(0,60-Math.floor((Date.now()-started)/1000)));
   if(!response.ok)throw Error(result.error||"Nie udało się odzyskać ogłoszenia.");
   if(action==="preview")setPreview(result);else{changed();setMessage(result.factEvidenceStatus==="partial"?"Zapisano sprawę i historię, ale nie wszystkie dowody kwoty/planu. Otwórz sprawę w rejestrze, aby je zweryfikować.":"Zapisano oryginał BZP oraz potwierdzoną historię. Odświeżono rejestr.");onSaved();if(result.factEvidenceStatus!=="partial")onSelect(result.id);}
  }catch(e){setMessage(e instanceof Error?e.message:"Błąd odczytu.");}finally{setBusy(false);}
 }
 function fields(row:Selected,label:string,update:(value:Selected)=>void){
  return <><label className={styles.field}>{label} – numer<input required maxLength={24} placeholder="2026/BZP 00582494/01" value={row.number} onChange={e=>update({...row,number:e.target.value})} disabled={busy}/></label>
   <label className={styles.field}>{label} – dzień publikacji<input type="date" required value={row.day} onChange={e=>update({...row,day:e.target.value})} disabled={busy}/></label></>;
 }
 return <details id="tender-bzp-recovery" className={styles.panel}><summary>Odzyskaj pojedyncze postępowanie BZP</summary><div className={styles.stack}>
  <p className={styles.muted}>Podaj dokładny numer i dzień publikacji oryginału, do czterech powiązanych zmian oraz opcjonalnie pełny identyfikator działki wskazanej w opisie robót. Sprawdzę ciągłość terminów i rzeczywiste miejsce. Odczyt jest ograniczony do wybranych ogłoszeń; nie uruchamia skanu regionalnego. Nie potwierdza wszystkich zmian pozaterminowych.</p>
  <form className={styles.stack} onSubmit={e=>{e.preventDefault();void request("preview");}}>
   <div className={styles.toolbar}>{fields(original,"Oryginał BZP",v=>{setOriginal(v);changed();})}</div>
   {changes.map((row,i)=><div className={styles.toolbar} key={i}>{fields(row,`Zmiana ${i+1}`,v=>updateChange(i,v))}<button type="button" className={styles.button} disabled={busy} onClick={()=>{setChanges(rows=>rows.filter((_,j)=>j!==i));changed();}}>Usuń zmianę</button></div>)}
   <div className={styles.toolbar}><button type="button" className={styles.button} disabled={busy||changes.length>=4} onClick={()=>{setChanges(rows=>[...rows,empty()]);changed();}}>Dodaj zmianę</button>
    <label className={styles.field}>Działka EGiB (opcjonalnie)<input maxLength={44} placeholder="123456_2.0001.123" value={parcelId} onChange={e=>{setParcelId(e.target.value);changed();}} disabled={busy}/></label>
    <button type="submit" className={styles.primary} disabled={busy||wait>0}>{busy?"Odczytuję…":"Zweryfikuj źródła BZP"}</button></div>
  </form>
  {wait>0&&<p className={styles.muted}>Limit źródła: następny odczyt za {wait} s. Przed zapisem ponownie zweryfikuję dane.</p>}
  {message&&<p role="status">{message}</p>}
  {preview&&<div className={styles.stack}><h3>{preview.original.title}</h3>
   <p>{preview.original.buyer} · {preview.worksite} · {preview.distanceKm.toLocaleString("pl-PL")} km (bufor ±{preview.accuracyKm} km)</p>
   <p>Termin pierwotny: {format(preview.original.historicalDeadline)} · aktualny: <strong>{format(preview.effectiveDeadline)}</strong></p>
   {preview.facts&&<p><b>Kwota:</b> {preview.facts.officialValue!==null?preview.facts.officialValue.toLocaleString("pl-PL",{style:"currency",currency:"PLN"})+" netto · 4.1.5 BZP":"nie ustalono jednoznacznej wartości w oryginale"}{preview.facts.plan&&<> · Plan {preview.facts.plan.ref} {preview.facts.plan.positions.join(", ")}{preview.facts.plan.positionTitle&&" – "+preview.facts.plan.positionTitle}. Kwota planu wymaga odczytu.</>}</p>}
   <p><a href={preview.original.sourceUrl} target="_blank" rel="noreferrer">Oryginał {preview.original.id}</a></p>
   {preview.revisions.map(r=><p key={r.id}><a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.id}</a> · {r.before&&r.after?`${format(r.before)} → ${format(r.after)}`:"Zmiana bez odczytanej zmiany terminu"}</p>)}
   {preview.parcel&&<p>Potwierdzona działka: {preview.parcel.id} (GUGiK ULDK)</p>}
   {preview.status==="existing"?<><p>Postępowanie już istnieje. Nie nadpisano żadnego rekordu.</p>{preview.existing.map(c=><button type="button" className={styles.button} key={c.id} onClick={()=>onSelect(c.id)}>Otwórz zapis ({c.status})</button>)}</>:preview.status==="deferred"?<p>Postępowanie jest już w kolejce weryfikacji. Nie dodano duplikatu.</p>:<>
    <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam zapis nowego postępowania i wskazanych zmian. Wiem, że mogą istnieć inne zmiany, których ten odczyt nie obejmuje.</label>
    <button type="button" className={styles.primary} disabled={!confirmed||busy||wait>0} onClick={()=>void request("admit")}>Zapisz jako nowe postępowanie</button></>}
  </div>}
 </div></details>;
}
