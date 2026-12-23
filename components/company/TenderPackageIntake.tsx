"use client";
import {useState,type FormEvent} from "react";
import type {PackageItem} from "@/lib/tenders/document-package";
import styles from "./TenderLoop.module.css";

type Inventory={archiveSha256:string;items:PackageItem[];ignored:string[]};
type Preview={name:string;path:string;sha256:string;archiveSha256:string;text:string;truncated:boolean;missingPages:number;readPages:number|null};
export default function TenderPackageIntake({workspaceId,tenderId,busy,onSave}:{workspaceId:string;tenderId:string;busy:boolean;onSave:(doc:{title:string;source_url:string|null;content_excerpt:string})=>Promise<boolean>}){
 const [file,setFile]=useState<File|null>(null),[inventory,setInventory]=useState<Inventory|null>(null),[preview,setPreview]=useState<Preview|null>(null),[source,setSource]=useState(""),[loading,setLoading]=useState(false),[error,setError]=useState(""),[results,setResults]=useState<Record<string,string>>({});
 async function request(mode:"inventory"|"preview",item?:PackageItem){
  if(!file||loading||busy)return;
  setPreview(null);setSource("");setError("");
  if(file.size>2*1024*1024){setError("Paczka przekracza 2 MB; podziel ją lokalnie.");return;}
  setLoading(true);
  try{
   const p=new URLSearchParams({workspaceId,tenderId,mode});
   if(item&&inventory){p.set("path",item.path);p.set("sha256",item.sha256);p.set("archiveSha256",inventory.archiveSha256);}
   const response=await fetch(`/api/company/tenders/document-package?${p}`,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/octet-stream"},body:file});
   const data=await response.json();if(!response.ok)throw new Error(data.error||"Nie udało się odczytać.");
   if(mode==="inventory"){setInventory(data);setResults({});}else if(item){setPreview(data);setResults(v=>({...v,[item.path]:"Wyciąg do weryfikacji"}));}
  }catch(e){const msg=e instanceof Error?e.message:"Błąd odczytu.";setError(msg);if(item)setResults(v=>({...v,[item.path]:`Nieodczytany: ${msg}`}));else setInventory(null);}
  finally{setLoading(false);}
 }
 function scan(event:FormEvent){event.preventDefault();void request("inventory");}
 return <details className={styles.listItem}><summary>Import paczki ZIP dokumentacji (z podglądem)</summary>
 <p className={styles.muted}>ZIP maks. 2 MB, 24 wpisy, 12 MB po rozpakowaniu. Odczyt pojedynczo: PDF do 20 stron, DOCX, XLSX, TXT, CSV. Większe paczki podziel lokalnie. Brak zapisu plików binarnych, OCR i automatycznego pobierania. Spis nie potwierdza kompletności dokumentacji.</p>
 <form className={styles.stack} onSubmit={scan}><label>Paczka dokumentów <input type="file" accept=".zip" disabled={loading||busy} onChange={e=>{setFile(e.currentTarget.files?.[0]??null);setPreview(null);setInventory(null);setResults({});setError("");setSource("");}}/></label><button className={styles.primary} disabled={!file||loading||busy}>{loading?"Odczytuję…":"Odczytaj spis ZIP"}</button></form>
 {error&&<p role="alert">{error}</p>}
 {inventory&&<div className={styles.stack}><p><b>{inventory.items.length} plików</b> · {inventory.items.filter(x=>x.status==="candidate").length} do indywidualnej próby odczytu · {Object.values(results).filter(x=>x==="Zapisano").length} zapisanych w tej sesji.</p>
 {inventory.ignored.length>0&&<p className={styles.muted}>Pominięte metadane: {inventory.ignored.join(", ")}</p>}
 {inventory.items.map(item=><div key={item.path} className={styles.listItem}><b style={{overflowWrap:"anywhere"}}>{item.path}</b><p className={styles.muted}>{item.size.toLocaleString("pl-PL")} B · {item.reason??results[item.path]??"Nieodczytany — zgodna sygnatura, niezweryfikowana zawartość."}</p>
 {item.status==="candidate"&&<button type="button" className={styles.button} disabled={loading||busy||results[item.path]==="Zapisano"} onClick={()=>void request("preview",item)}>Odczytaj plik do podglądu</button>}</div>)}
 </div>}
 {preview&&<div className={styles.stack}><p><b style={{overflowWrap:"anywhere"}}>{preview.path}</b> · {preview.readPages!=null?`${preview.readPages} stron · `:""}{preview.text.length} znaków</p>{(preview.truncated||preview.missingPages>0)&&<p role="status">Wyciąg ograniczony{preview.missingPages?`; ${preview.missingPages} stron bez tekstu`:""}. Nie potwierdza kompletności.</p>}
 <textarea aria-label="Podgląd pliku z ZIP" readOnly value={preview.text} rows={8}/><label>Publiczny adres źródłowy pliku (opcjonalny)<input type="url" value={source} onChange={e=>setSource(e.currentTarget.value)} maxLength={2048}/></label>
 <div className={styles.actions}><button type="button" className={styles.primary} disabled={loading||busy} onClick={async()=>{const p=preview;setLoading(true);try{const ok=await onSave({title:p.path,source_url:source.trim()||null,content_excerpt:`[Wyciąg z lokalnego pliku; SHA-256: ${p.sha256}; ${p.truncated?"odczyt ograniczony":"odczyt natywny"}; strony PDF bez tekstu: ${p.missingPages}; nie pełna dokumentacja ani OCR]\n[Paczka ZIP: ${(file?.name??"lokalna").replace(/[\u0000-\u001f\u007f]/g," ").slice(0,250)}; SHA-256: ${p.archiveSha256}; ścieżka: ${p.path}]\n${p.text}`});if(ok){setResults(v=>({...v,[p.path]:"Zapisano"}));setPreview(null);setSource("");}}finally{setLoading(false);}}}>Zapisz ten wyciąg jako wersję</button><button type="button" className={styles.button} disabled={busy||loading} onClick={()=>{setResults(v=>({...v,[preview.path]:"Pominięto decyzją użytkownika"}));setPreview(null);setSource("");}}>Pomiń plik</button></div></div>}
 </details>;
}
