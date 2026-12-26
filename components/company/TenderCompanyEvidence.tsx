"use client";
import {useEffect,useState} from "react";
import {COMPANY_EVIDENCE_TYPES,COMPANY_EVIDENCE_LIMIT,COMPANY_EVIDENCE_STATUS,parseCompanyEvidence,parseCompanyEvidenceState,companyEvidenceStatus,type CompanyEvidence,type CompanyEvidenceState,type CompanyEvidenceType,type ReferenceWork} from "@/lib/tenders/company-evidence";
import {localWarsawDate} from "@/lib/tenders/subcontractor-comparison";
import styles from "./TenderLoop.module.css";

const endpoint="/api/company/tenders/company-evidence";
const blank=():CompanyEvidence=>({id:crypto.randomUUID(),type:"reference",title:"",issuer:"",reference:"",scope:"",issuedOn:null,validity:"unknown",validUntil:null,valueNet:null,source:"",reviewed:false,archived:false});
const blankWork=():ReferenceWork=>({workIdentifier:null,completedOn:null,valueGross:null,valuedScope:null});
type Draft={record:CompanyEvidence;revision:number;newRecord:boolean};
export default function TenderCompanyEvidence({workspaceId}:{workspaceId:string}){
 const [open,setOpen]=useState(false),[data,setData]=useState<CompanyEvidenceState|null>(null),[draft,setDraft]=useState<Draft|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[reload,setReload]=useState(0),[filter,setFilter]=useState<"active"|"all"|"review"|"expired"|"soon">("active"),[kind,setKind]=useState<CompanyEvidenceType|"all">("all"),[query,setQuery]=useState("");
 const today=localWarsawDate(),url=endpoint+"?workspaceId="+encodeURIComponent(workspaceId);
 useEffect(()=>{if(!open)return;const ctrl=new AbortController();fetch(url,{signal:ctrl.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error??"Błąd odczytu.");const state=parseCompanyEvidenceState(b.state);if(!state)throw Error("Nieprawidłowa odpowiedź.");if(!ctrl.signal.aborted){setData(state);setError("");}}).catch(e=>{if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");});return()=>ctrl.abort();},[open,url,reload]);
 function modify(patch:Partial<CompanyEvidence>){setDraft(d=>{if(!d)return d;const record={...d.record,...patch,reviewed:false};if(record.type!=="reference")delete record.referenceWork;return {...d,record};});setError("");}
 function modifyWork(patch:Partial<ReferenceWork>){if(draft?.record.type==="reference")modify({referenceWork:{...(draft.record.referenceWork??blankWork()),...patch}});}
 async function save(records:CompanyEvidence[],revision:number){
  if(!data||busy)return;
  if(revision!==data.revision){setError("Biblioteka została zmieniona. Anuluj edycję i wczytaj aktualne dane.");return;}
  const parsed=parseCompanyEvidence(records);if(!parsed){setError("Sprawdź wymagane pola, daty, limit i unikalny numer dowodu.");return;}
  setBusy(true);setError("");
  try{const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,revision,records:parsed})});const b=await r.json();if(!r.ok)throw Error(b.error??"Błąd zapisu.");const state=parseCompanyEvidenceState(b.state);if(!state)throw Error("Nieprawidłowa odpowiedź zapisu.");setData(state);setDraft(null);}
  catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");}finally{setBusy(false);}
 }
 const status=(r:CompanyEvidence)=>companyEvidenceStatus(r,today);
 const rows=(data?.records??[]).filter(r=>(filter==="all"||filter==="active"&&!r.archived||filter===status(r))&&(kind==="all"||kind===r.type)&&[r.title,r.issuer,r.reference,r.scope].join(" ").toLocaleLowerCase("pl-PL").includes(query.trim().toLocaleLowerCase("pl-PL")));
 const counts={active:data?.records.filter(r=>!r.archived).length??0,soon:data?.records.filter(r=>status(r)==="soon").length??0,expired:data?.records.filter(r=>status(r)==="expired").length??0,review:data?.records.filter(r=>status(r)==="review").length??0};
 return <details className={styles.documentSemanticPanel} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><strong>Biblioteka dowodów firmy</strong> · {data?counts.active:"administratorzy Przetargów"}</summary>
  <p className={styles.muted}>Rejestr metadanych dokumentów w tej firmie, dostępny jedynie dla administratorów Przetargów. Nie przesyłaj PESEL, danych kontaktowych pracowników, CV, dokumentów tożsamości ani plików. Wpisuj rolę i zakres uprawnień, a nie nazwisko. Źródło to opis miejsca oryginału, nie zdalne pobranie dokumentu.</p>
  {error&&<p role="alert" className={styles.notice}>{error} <button type="button" className={styles.button} disabled={busy} onClick={()=>{setDraft(null);setData(null);setReload(n=>n+1);}}>Odśwież</button></p>}
  {open&&!data&&!error&&<p role="status">Wczytuję bibliotekę…</p>}
  {data&&<>
   <div className={styles.documentSemanticMetrics}><div><small>Aktywne</small><strong>{counts.active}</strong></div><div><small>Wygasają ≤30 dni / wygasłe</small><strong>{counts.soon} / {counts.expired}</strong></div><div><small>Do weryfikacji</small><strong>{counts.review}</strong></div></div>
   <div className={styles.grid}><label className={styles.field}>Typ<select value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="all">Wszystkie typy</option>{Object.entries(COMPANY_EVIDENCE_TYPES).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
   <label className={styles.field}>Widok<select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="active">Aktywne</option><option value="review">Do weryfikacji</option><option value="soon">Wygasają wkrótce</option><option value="expired">Wygasłe</option><option value="all">Wszystkie z archiwum</option></select></label>
   <label className={styles.field}>Szukaj w rejestrze<input value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
   <button type="button" className={styles.primary} disabled={busy||!!draft||data.records.length>=COMPANY_EVIDENCE_LIMIT} onClick={()=>{setDraft({record:blank(),revision:data.revision,newRecord:true});setError("");}}>Dodaj dowód firmy</button>
   <p className={styles.muted}>Zapisano {data.records.length}/{COMPANY_EVIDENCE_LIMIT} rekordów. Aktualność liczona według daty wzorcowej i potwierdzenia administratora, nie według automatycznej interpretacji SWZ. Nie potwierdza spełnienia warunku.</p>
   {draft&&<div className={styles.listItem}>
    <h4>{draft.newRecord?"Nowy dowód":"Edycja dowodu"}</h4>
    <div className={styles.grid}>
     <label className={styles.field}>Typ dowodu<select value={draft.record.type} onChange={e=>modify({type:e.target.value as CompanyEvidenceType})}>{Object.entries(COMPANY_EVIDENCE_TYPES).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
     <label className={styles.field}>Nazwa dokumentu<input maxLength={150} value={draft.record.title} onChange={e=>modify({title:e.target.value})}/></label>
     <label className={styles.field}>Wystawca (organizacja)<input maxLength={150} value={draft.record.issuer} onChange={e=>modify({issuer:e.target.value})}/></label>
     <label className={styles.field}>Numer / identyfikator dokumentu<input maxLength={100} value={draft.record.reference} onChange={e=>modify({reference:e.target.value})}/></label>
     <label className={styles.field}>Data wystawienia<input type="date" value={draft.record.issuedOn??""} onChange={e=>modify({issuedOn:e.target.value||null})}/></label>
     <label className={styles.field}>Ważność<select value={draft.record.validity} onChange={e=>modify({validity:e.target.value as CompanyEvidence["validity"],validUntil:null})}><option value="unknown">Nieustalona</option><option value="dated">Termin określony w dokumencie</option><option value="no_expiry">Brak daty ważności w dokumencie</option></select></label>
     {draft.record.validity==="dated"&&<label className={styles.field}>Ważny do<input type="date" value={draft.record.validUntil??""} onChange={e=>modify({validUntil:e.target.value||null})}/></label>}
     <label className={styles.field}>Wartość netto PLN (jeśli dotyczy, puste = nieustalone)<input type="number" min="0" step="0.01" value={draft.record.valueNet??""} onChange={e=>modify({valueNet:e.target.value===""?null:e.target.valueAsNumber})}/></label>
     {draft.record.type==="reference"&&<>
      <label className={styles.field}>Identyfikator wykonanej umowy / zadania (ten sam dla kilku dowodów)<input maxLength={100} value={draft.record.referenceWork?.workIdentifier??""} onChange={e=>modifyWork({workIdentifier:e.target.value||null})}/></label>
      <label className={styles.field}>Data zakończenia robót (nie data referencji)<input type="date" value={draft.record.referenceWork?.completedOn??""} onChange={e=>modifyWork({completedOn:e.target.value||null})}/></label>
      <label className={styles.field}>Udokumentowana wartość brutto PLN (bez wyliczania z VAT)<input type="number" min="0" step="0.01" value={draft.record.referenceWork?.valueGross??""} onChange={e=>modifyWork({valueGross:e.target.value===""?null:e.target.valueAsNumber})}/></label>
      <label className={styles.field}>Zakres, którego dotyczy podana wartość netto / brutto<textarea maxLength={500} value={draft.record.referenceWork?.valuedScope??""} onChange={e=>modifyWork({valuedScope:e.target.value||null})}/></label>
     </>}
     <label className={styles.field}>Zakres robót / uprawnień / dowodu<textarea maxLength={500} value={draft.record.scope} onChange={e=>modify({scope:e.target.value})}/></label>
     <label className={styles.field}>Odwołanie do oryginału (np. katalog firmowy, numer pliku; tekst)<textarea maxLength={300} value={draft.record.source} onChange={e=>modify({source:e.target.value})}/></label>
    </div>
    <label className={styles.field}><span><input type="checkbox" checked={draft.record.reviewed} onChange={e=>setDraft({...draft,record:{...draft.record,reviewed:e.target.checked}})}/> Potwierdzam zgodność wpisu z oryginałem i brak zbędnych danych osobowych.</span></label>
    <div className={styles.actions}><button type="button" className={styles.primary} disabled={busy||!parseCompanyEvidence([draft.record])} onClick={()=>void save(draft.newRecord?[...data.records,draft.record]:data.records.map(r=>r.id===draft.record.id?draft.record:r),draft.revision)}>Zapisz dowód</button><button type="button" className={styles.button} disabled={busy} onClick={()=>setDraft(null)}>Anuluj</button></div>
   </div>}
   {!rows.length&&<p className={styles.muted}>Brak dowodów w tym widoku.</p>}
   {rows.map(r=><article key={r.id} className={styles.documentSemanticCitation}><div><strong>{r.title} · {COMPANY_EVIDENCE_TYPES[r.type]}</strong><span>{COMPANY_EVIDENCE_STATUS[status(r)]}</span></div><p>{r.issuer} · {r.reference}</p><small>Wystawiono: {r.issuedOn??"nieustalone"} · Ważność: {r.validity==="dated"?r.validUntil:r.validity==="no_expiry"?"brak daty w zapisie":"nieustalona"}</small><p>{r.scope}</p>{r.valueNet!==null&&<p>Wartość: {r.valueNet.toLocaleString("pl-PL",{style:"currency",currency:"PLN"})} netto</p>}{r.type==="reference"&&<><p>Umowa / zadanie: {r.referenceWork?.workIdentifier??"nieustalone"} · zakończenie: {r.referenceWork?.completedOn??"nieustalone"}</p>{r.referenceWork?.valueGross!=null&&<p>Wartość brutto: {r.referenceWork.valueGross.toLocaleString("pl-PL",{style:"currency",currency:"PLN"})}</p>}<small>Zakres podanej wartości: {r.referenceWork?.valuedScope??"nieustalony"}</small></>}<small>Odwołanie: {r.source}</small><div className={styles.actions}><button type="button" className={styles.button} disabled={busy||!!draft} onClick={()=>setDraft({record:r,revision:data.revision,newRecord:false})}>Edytuj</button><button type="button" className={styles.button} disabled={busy||!!draft} onClick={()=>{if(window.confirm(r.archived?"Przywrócić dowód do rejestru?":"Przenieść dowód do archiwum?"))void save(data.records.map(x=>x.id===r.id?{...x,archived:!x.archived}:x),data.revision);}}>{r.archived?"Przywróć":"Archiwizuj"}</button></div></article>)}
  </>}
 </details>;
}
