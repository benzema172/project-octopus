"use client";
import {useContext,useRef,useState} from "react";
import {parseClarificationSource,type ClarificationSource,type SourceAnswerState} from "@/lib/tenders/clarification-source";
import {DraftFormContext} from "./tender-draft-context";
import styles from "./TenderLoop.module.css";

type Case={id:string;external_id?:string|null;procedure_url?:string|null;reference?:string|null};
type Preview={plan:SourceAnswerState[];digest:string;revision:number;documents:number};
type Props={workspaceId:string;tender:Case;busy:boolean;mutate:(action:string,extra?:Record<string,unknown>,message?:string)=>Promise<boolean>};
const validPreview=(v:unknown,source:ClarificationSource):v is Preview=>{
 const x=v as Preview;
 return !!x&&typeof x.digest==="string"&&/^[a-f0-9]{64}$/.test(x.digest)&&Number.isInteger(x.revision)&&x.revision>=0&&Number.isInteger(x.documents)&&x.documents>0&&Array.isArray(x.plan)&&x.plan.length===source.items.length&&x.plan.every((item,i)=>item.number===source.items[i].number&&["new","existing","conflict"].includes(item.state)&&Array.isArray(item.existingIds));
};
export default function TenderClarificationSourceImport({workspaceId,tender,busy,mutate}:Props){
 const clearDraft=useContext(DraftFormContext),form=useRef<HTMLFormElement>(null),generation=useRef(0);
 const [source,setSource]=useState<ClarificationSource|null>(null),[preview,setPreview]=useState<Preview|null>(null),[work,setWork]=useState(false),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("");
 const reset=(keepStatus=false)=>{generation.current++;setSource(null);setPreview(null);setConfirmed(false);setError("");if(!keepStatus)setStatus("");setWork(false);if(form.current){form.current.reset();clearDraft(form.current);}};
 async function read(file:File|undefined){
  const token=++generation.current;setSource(null);setPreview(null);setConfirmed(false);setError("");setStatus("");setWork(!!file);
  if(!file)return;
  try{if(file.size>512000)throw Error("Pakiet przekracza 512 KB.");const parsed=parseClarificationSource(JSON.parse(await file.text()),tender);
   if(!parsed)throw Error("Nieprawidłowy pakiet lub niezgodna sprawa. Nie odczytano odpowiedzi.");
   if(token===generation.current)setSource(parsed);
  }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:"Błąd odczytu.");}
  finally{if(token===generation.current)setWork(false);}
 }
 async function review(){
  if(!source||busy||work)return;const token=++generation.current;
  setWork(true);setPreview(null);setConfirmed(false);setError("");
  try{const response=await fetch("/api/company/tenders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"previewClarificationSource",workspaceId,tenderId:tender.id,source})});
   const data=await response.json();if(!response.ok||!validPreview(data,source))throw Error(data.error??"Nieprawidłowy podgląd.");
   if(token===generation.current)setPreview(data);
  }catch(e){if(token===generation.current)setError(e instanceof Error?e.message:"Błąd podglądu.");}
  finally{if(token===generation.current)setWork(false);}
 }
 const fresh=preview?.plan.filter(x=>x.state==="new").length??0,existing=preview?.plan.filter(x=>x.state==="existing").length??0,conflict=preview?.plan.filter(x=>x.state==="conflict").length??0;
 async function save(){
  if(!source||!preview||!confirmed||busy||work||!fresh||conflict)return;
  setWork(true);
  if(await mutate("saveClarificationSource",{tenderId:tender.id,source,digest:preview.digest,confirmed:true},"Zapisano zweryfikowany zestaw odpowiedzi do rozpatrzenia.")){setStatus("Zapisano nowe odpowiedzi. Istniejące zachowano bez zmian.");reset(true);}
  else {setPreview(null);setConfirmed(false);setError("Nie potwierdzono zapisu. Sprawdź aktualny podgląd; nie ponawiaj w ciemno.");setWork(false);}
 }
 return <details className={styles.auditGroup}><summary>Import numerowanych odpowiedzi ze źródła (JSON)</summary>
  <form ref={form} data-tender-draft="true" className={styles.stack} onSubmit={e=>{e.preventDefault();void review();}}>
   <p className={styles.muted}>Pakiet z analizowanego dokumentu publicznego. Sprawdzamy numer sprawy, dokładne źródło dokumentu, numer pytania i zapisane odpowiedzi. Bez duplikatów, automatycznej zmiany wyceny lub wysyłki do zamawiającego.</p>
   <label className={styles.field}>Pakiet pytań i odpowiedzi<input aria-label="Pakiet numerowanych odpowiedzi JSON" type="file" accept=".json,application/json" disabled={busy||work} onChange={e=>void read(e.target.files?.[0])}/></label>
   {source&&<><p><strong>{source.sourceFile}</strong> · {source.sourceDate} · {source.items.length} odpowiedzi · SHA-256 {source.sourceSha256.slice(0,12)}…</p><p><a href={source.sourceUrl} target="_blank" rel="noreferrer">Otwórz dokument źródłowy ↗</a></p><button className={styles.button} disabled={busy||work} type="submit">Sprawdź zestaw i istniejące odpowiedzi</button></>}
   {preview&&<><p role="status"><strong>{fresh} nowych · {existing} istniejących · {conflict} sprzecznych</strong> · rewizja kosztorysu {preview.revision||"brak"}</p>
    <ul className={styles.stack}>{source?.items.map((item,i)=><li key={item.number}><details className={styles.auditGroup}><summary>Nr {item.number} · {preview.plan[i].state==="new"?"Nowa":preview.plan[i].state==="existing"?"Już zapisano":"Sprzeczność – nie zapisujemy"}</summary><p className={styles.body}>{item.excerpt}</p><p><strong>Wpływ do sprawdzenia:</strong> {item.impact}</p></details></li>)}</ul>
    {conflict>0?<p role="alert">Pakiet zawiera sprzeczność. Najpierw porównaj istniejący wpis i źródło. Nie wprowadzono zmian.</p>:fresh>0?<><label><input type="checkbox" checked={confirmed} disabled={busy||work} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam zgodność źródła oraz zapis wyłącznie nowych odpowiedzi do rozpatrzenia.</label><button type="button" className={styles.primary} disabled={!confirmed||busy||work} onClick={()=>void save()}>Zapisz {fresh} nowych odpowiedzi</button></>:<p>Wszystkie odpowiedzi już istnieją. Nie zmieniono danych.</p>}</>}
   {work&&<p role="status">Sprawdzam pakiet…</p>}{error&&<p role="alert" className={styles.notice}>{error}</p>}{status&&<p role="status">{status}</p>}
   {source&&!work&&<button type="button" className={styles.button} disabled={busy} onClick={()=>reset()}>Anuluj import</button>}
  </form>
 </details>;
}
