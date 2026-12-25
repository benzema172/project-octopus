"use client";
import {useState} from "react";
import styles from "./TenderLoop.module.css";
type Preview={original:{id:string;title:string;buyer:string;publicationDate:string};change:{id:string;publicationDate:string}|null;sourceUrl:string;changeUrl:string|null;worksite:string;distanceKm:number;accuracyKm:number;deadline:string;estimatedValue:number|null;digest:string;status:"ready"|"existing"|"deferred";existing:{id:string;status:string}[]};
export default function TenderTedRecovery({workspaceId,onSelect,onSaved}:{workspaceId:string;onSelect:(id:string)=>void;onSaved:()=>void}){
 const [originalId,setOriginalId]=useState(""),[changeId,setChangeId]=useState(""),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState("");
 const endpoint="/api/company/tenders/ted-recovery?"+new URLSearchParams({workspaceId});
 async function request(action:"preview"|"admit"){
  setBusy(true);setMessage("");if(action==="preview"){setPreview(null);setConfirmed(false);}
  try{
   const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,originalId,changeId,...(action==="admit"?{digest:preview?.digest,confirmed}: {})})});
   const result=await response.json();if(!response.ok)throw Error(result.error||"Nie udało się odzyskać ogłoszenia.");
   if(action==="preview"){setPreview(result);}else{setPreview(null);setConfirmed(false);setMessage("Zapisano oryginał i potwierdzoną historię. Odświeżono rejestr.");onSaved();onSelect(result.id);}
  }catch(e){setMessage(e instanceof Error?e.message:"Błąd odczytu.");}finally{setBusy(false);}
 }
 return <details id="tender-ted-recovery" className={styles.panel}><summary>Odzyskaj pojedyncze ogłoszenie TED z archiwum</summary><div className={styles.stack}>
  <p className={styles.muted}>Podaj dokładny numer oryginalnego ogłoszenia i ewentualnie jednej zmiany wskazującej bezpośrednio ten oryginał. Odczyt maksymalnie dwóch oficjalnych XML po 2 MB; bez ponownego skanu Search API. Nie potwierdza kompletności wszystkich zmian.</p>
  <form className={styles.toolbar} onSubmit={e=>{e.preventDefault();void request("preview");}}>
   <label className={styles.field}>Oryginał TED<input required maxLength={14} pattern="[0-9]{1,9}-[0-9]{4}" placeholder="123456-2026" value={originalId} onChange={e=>{setOriginalId(e.target.value);setPreview(null);setConfirmed(false);}} disabled={busy}/></label>
   <label className={styles.field}>Bezpośrednia zmiana (opcjonalnie)<input maxLength={14} pattern="[0-9]{1,9}-[0-9]{4}" placeholder="123457-2026" value={changeId} onChange={e=>{setChangeId(e.target.value);setPreview(null);setConfirmed(false);}} disabled={busy}/></label>
   <button type="submit" className={styles.primary} disabled={busy}>{busy?"Odczytuję…":"Zweryfikuj oryginał i zmianę"}</button>
  </form>
  {message&&<p role="status">{message}</p>}
  {preview&&<div className={styles.stack}><h3>{preview.original.title}</h3>
   <p>{preview.original.buyer} · {preview.worksite} · {preview.distanceKm.toLocaleString("pl-PL")} km (dokładność ok. ±{preview.accuracyKm} km)</p>
   <p>Termin: {new Date(preview.deadline).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"})} · {preview.estimatedValue===null?"Brak potwierdzonego aktualnego szacunku":`Szacunek ${Number(preview.estimatedValue).toLocaleString("pl-PL")} zł netto (nie budżet)`}</p>
   <p><a href={preview.sourceUrl} target="_blank" rel="noreferrer">Oryginał {preview.original.id}</a> {preview.change&&preview.changeUrl&&<> · <a href={preview.changeUrl} target="_blank" rel="noreferrer">Zmiana {preview.change.id}</a></>}</p>
   {preview.status==="existing"?<><p>Istnieje zapis tej publikacji lub procedury. Nie nadpisano żadnego rekordu.</p>{preview.existing.map(c=><button type="button" className={styles.button} key={c.id} onClick={()=>onSelect(c.id)}>Otwórz istniejący zapis ({c.status})</button>)}</>:preview.status==="deferred"?<p>Publikacja jest już w kolejce weryfikacji. Nie dodano duplikatu.</p>:<>
   <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam zapis nowego postępowania z dokładnie tych dokumentów. Wiem, że mogą istnieć inne zmiany, których ten odczyt nie obejmuje.</label>
   <button type="button" className={styles.primary} disabled={!confirmed||busy} onClick={()=>void request("admit")}>Zapisz jako nowe postępowanie</button></>}
  </div>}
 </div></details>;
}
