"use client";
import {useState} from "react";
import type {ImportedScopeRow} from "../../lib/tenders/scope-import";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
type Preview={rows:ImportedScopeRow[];fileName:string;sheet:string;skippedBlankRows:number};
export default function TenderWorkbookScope({workspaceId,tenderId,disabled,remaining,onConfirm}:{workspaceId:string;tenderId:string;disabled:boolean;remaining:number;onConfirm:(rows:ImportedScopeRow[],source:"boq"|"design")=>boolean}){
 const [file,setFile]=useState<File|null>(null),[sheet,setSheet]=useState(""),[first,setFirst]=useState("2"),[last,setLast]=useState("2");
 const [description,setDescription]=useState("B"),[unit,setUnit]=useState("C"),[quantity,setQuantity]=useState("D"),[reference,setReference]=useState("A");
 const [source,setSource]=useState<""|"boq"|"design">(""),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const blocked=busy||disabled;
 const ath=Boolean(file?.name.toLowerCase().endsWith(".ath"));
 function changed(){setError("");setPreview(null);}
 async function load(){
  if(!file||!source||blocked)return;
  changed();setBusy(true);
  try{
   if(file.size>2*1024*1024||!ath&&!file.name.toLowerCase().endsWith(".xlsx"))throw new Error("Wybierz XLSX lub ATH do 2 MB.");
   const p=new URLSearchParams({workspaceId,tenderId,fileName:file.name,sheet,first,last,description,unit,quantity,reference});
   if(ath)p.set("format","ath");
   const response=await fetch("/api/company/tenders/scope-preview?"+p,{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:file,cache:"no-store"});
   const data=await response.json();
   if(!response.ok||!Array.isArray(data.rows))throw new Error(data.error||"Nie udało się odczytać pliku.");
   setPreview(data);
  }catch(e){setError(e instanceof Error?e.message:"Błąd importu.");}
  finally{setBusy(false);}
 }
 return <details className={s.editor}><summary>Import zakresu z pliku Excel (XLSX) lub ATH</summary>
  <p className={base.muted}>Wybierz dokładny arkusz i zakres wierszy danych (bez nagłówków i sum), a następnie przypisz cztery kolumny. Do 750 pozycji i 2 MB. Nie odczytujemy cen, formuł ani makr. ATH tekstowy wf=1/4: odczyt zapisanych ilości i wszystkich sekcji pozycji (bez oceny aktywności, cen, nakładów i obliczeń); inne warianty wymagają eksportu do XLSX/CSV. PDF z warstwą tekstową można mapować osobno w imporcie PDF.</p>
  <div className={s.grid}>
   <label className={base.field}>Plik XLSX lub ATH<input type="file" accept=".xlsx,.ath" disabled={blocked} onChange={e=>{changed();setFile(e.target.files?.[0]??null);}}/></label>
   <label className={base.field}>Źródło<select value={source} disabled={blocked} onChange={e=>{changed();setSource(e.target.value as typeof source);}}><option value="">Wybierz źródło</option><option value="boq">Przedmiar</option><option value="design">Projekt</option></select></label>
   {!ath&&<><label className={base.field}>Dokładna nazwa arkusza<input value={sheet} disabled={blocked} maxLength={31} onChange={e=>{changed();setSheet(e.target.value);}}/></label>
   {([[first,setFirst,"Pierwszy wiersz"],[last,setLast,"Ostatni wiersz"],[description,setDescription,"Kolumna opisu"],[unit,setUnit,"Kolumna j.m."],[quantity,setQuantity,"Kolumna ilości"],[reference,setReference,"Kolumna numeru pozycji"]] as const).map(([v,set,label])=><label key={label} className={base.field}>{label}<input disabled={blocked} value={v} maxLength={label.includes("wiersz")?4:2} onChange={e=>{changed();set(e.target.value);}}/></label>)}</>}
  </div>
  <button type="button" className={base.button} disabled={blocked||!file||(!ath&&!sheet.trim())||!source} onClick={load}>{busy?"Odczytuję…":"Podgląd importu "+(ath?"ATH":"XLSX")}</button>
  {error&&<p role="alert" className={base.alert}>{error}</p>}
  {preview&&<><p>{preview.rows.length} pozycji z {preview.fileName}, arkusz {preview.sheet}. Pominięte całkowicie puste wiersze: {preview.skippedBlankRows}. Wszystkie ceny pozostają niepotwierdzone. Podgląd nie zmienia kosztorysu.</p>
   <div className={s.wrap} role="region" aria-label="Podgląd importowanych obmiarów" tabIndex={0}><table className={s.table}><thead><tr><th>Opis</th><th>J.m.</th><th>Ilość</th><th>Odwołanie</th></tr></thead><tbody>{preview.rows.map((r,i)=><tr key={i}><td>{r.label}</td><td>{r.unit}</td><td>{r.quantity.toLocaleString("pl-PL",{maximumFractionDigits:6})}</td><td>{r.reference}</td></tr>)}</tbody></table></div>
   {preview.rows.length>remaining&&<p role="alert">Brak miejsca w kosztorysie: pozostało {Math.max(0,remaining)} pozycji.</p>}
   <button type="button" className={base.primary} disabled={blocked||!source||!preview.rows.length||preview.rows.length>remaining} onClick={()=>{if(source&&onConfirm(preview.rows,source)){setPreview(null);setFile(null);}else setError("Nie dodano danych: zakres powtarza już zapisaną pozycję lub nie mieści się w limicie.");}}>Potwierdź i dodaj zakres {ath?"ATH":"XLSX"} bez cen</button>
  </>}
 </details>;
}
