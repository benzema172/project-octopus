"use client";
import {useRef,useState} from "react";
import styles from "./TenderLoop.module.css";
import {auditOfferPackage,emptyFileReview,emptyTaskReview,inspectOfferFiles,OFFER_FORMATS,type OfferFile,type FileReview,type TaskReview} from "@/lib/tenders/offer-package-audit";
import {readSwzTaskBook,swzBookCurrent,SWZ_STAGES,type SwzTaskBook} from "@/lib/tenders/swz-document-tasks";

type Props={checklist:unknown;documentKey:string|null;deadline:unknown;pending:number;onDocument:(id:string)=>void};
const selectStyle={width:"100%",maxWidth:"100%",minWidth:0};
function Review({book,onDocument}:{book:SwzTaskBook;onDocument:Props["onDocument"]}){
 const [files,setFiles]=useState<OfferFile[]>([]),[taskReviews,setTaskReviews]=useState<Record<string,TaskReview>>({}),[fileReviews,setFileReviews]=useState<Record<string,FileReview>>({}),[confirmed,setConfirmed]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const fileInput=useRef<HTMLInputElement>(null),generation=useRef(0);
 const audit=auditOfferPackage(book,files,taskReviews,fileReviews,true,confirmed);
 async function select(list:FileList|null){
  const token=++generation.current;setError("");setLoading(true);setFiles([]);setTaskReviews({});setFileReviews({});setConfirmed(false);
  try{const items=await inspectOfferFiles(Array.from(list??[]));if(token===generation.current)setFiles(items);}
  catch(e){if(token===generation.current)setError(e instanceof Error?e.message:"Nie udało się odczytać plików.");}
  finally{if(token===generation.current)setLoading(false);if(fileInput.current)fileInput.current.value="";}
 }
 const taskPatch=(id:string,patch:Partial<TaskReview>)=>{setConfirmed(false);setTaskReviews(old=>({...old,[id]:{...(old[id]??emptyTaskReview()),...patch}}));};
 const filePatch=(id:string,patch:Partial<FileReview>)=>{setFileReviews(old=>({...old,[id]:{...(old[id]??emptyFileReview()),...patch}}));setConfirmed(false);};
 function download(){
  const report={schema:1,kind:"local_offer_package_review",recordedAt:new Date().toISOString(),documentKey:book.documentKey,offerAnchor:book.offerAnchor,bookRecordedAt:book.recordedAt,selectedListReviewed:confirmed,files,requirements:book.tasks.map(t=>({...t,review:taskReviews[t.id]??null})),fileReviews,result:audit,limitations:"Kontrola lokalnej listy. Nie jest potwierdzeniem ważności prawnej, podpisu, pełnej SWZ ani wysyłki."};
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="kontrola-paczki-ofertowej.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 return <div className={styles.stack} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
 <p className={styles.notice}>Pliki pozostają w tej przeglądarce. Wybierz wszystkie rzeczywiste pliki, które planujesz przekazać (ZIP rozpakuj lokalnie). Sprawdzamy SHA-256, rozmiar i rozpoznawalną strukturę formatu, nie ważność podpisu elektronicznego, treści, uprawnień ani zgodność prawną. Nietypowe formaty pozostają do weryfikacji. Wynik dotyczy tylko zapisanej i przez Ciebie sprawdzonej listy SWZ; nie zmienia statusu oferty.</p>
 <label className={styles.field}>Rzeczywiste pliki oferty (maks. 40, 20 MiB każdy, 100 MiB razem)<input ref={fileInput} style={selectStyle} type="file" multiple onChange={e=>void select(e.target.files)}/></label>
 {loading&&<p role="status">Odczyt i obliczanie skrótów lokalnie…</p>}{error&&<p role="alert" className={styles.notice}>{error}</p>}
 <div className={styles.listItem}><strong>{files.length} plików · {audit.results.filter(r=>r.ready).length}/{audit.required} sprawdzonych wymogów</strong><p>Termin ofert: {audit.date??"nieustalony"} · {audit.later} wymogów późniejszych · {audit.unknown} o nieustalonym etapie</p><p role="status">{audit.ready?"Sprawdzono wybraną listę i pliki – nie jest to potwierdzenie gotowości do złożenia oferty.":"Kontrola nieukończona – sprawdź braki i niepotwierdzone pozycje."}</p></div>
 {files.map(f=>{const r=fileReviews[f.id]??emptyFileReview();return <article className={styles.listItem} key={f.id}>
 <strong>{f.name} · {(f.size/1024).toFixed(1)} KiB</strong><p>{f.problem??"Rozpoznana sygnatura / struktura: "+f.format?.toUpperCase()}</p><small style={{overflowWrap:"anywhere"}}>SHA-256: {f.sha256}</small>
 <label className={styles.field}>Ważność dokumentu<select style={selectStyle} value={r.validity} onChange={e=>filePatch(f.id,{validity:e.target.value as FileReview["validity"],validUntil:"",validityBasis:""})}><option value="unknown">Nieustalona</option><option value="not_required">Nie dotyczy – potwierdzam po sprawdzeniu</option><option value="dated">Potwierdzona data ważności</option></select></label>
 {r.validity==="dated"&&<label className={styles.field}>Ważny do (włącznie)<input type="date" value={r.validUntil} onChange={e=>filePatch(f.id,{validUntil:e.target.value})}/></label>}
 {r.validity!=="unknown"&&<label className={styles.field}>Podstawa ważności / jej braku (dokument, SWZ lub własna weryfikacja)<input maxLength={300} value={r.validityBasis} onChange={e=>filePatch(f.id,{validityBasis:e.target.value})}/></label>}
 </article>;})}
 {book.tasks.map(t=>{const r=taskReviews[t.id]??emptyTaskReview(),result=audit.results.find(x=>x.id===t.id);return <article className={styles.listItem} key={t.id} style={{minWidth:0}}>
 <strong>{t.label} · {SWZ_STAGES[t.stage]}</strong><button className={styles.button} type="button" onClick={()=>onDocument(t.source.documentId)}>{t.source.title} · v{t.source.version} · {t.source.pageLabel===null?"strona nieustalona":"s. "+t.source.pageLabel}</button><p>„{t.source.quote}”</p>
 {t.stage==="offer"?<>
 <label className={styles.field}>Dodaj plik do wymogu<select style={selectStyle} value="" disabled={!files.length} onChange={e=>{if(e.target.value)taskPatch(t.id,{files:[...r.files,e.target.value],contentConfirmed:false});}}><option value="">Wybierz rzeczywisty plik</option>{files.filter(f=>!r.files.includes(f.id)).map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
 {r.files.map(id=><div key={id} className={styles.actions}><span style={{overflowWrap:"anywhere"}}>{files.find(f=>f.id===id)?.name??"Brak pliku"}</span><button className={styles.button} type="button" onClick={()=>taskPatch(t.id,{files:r.files.filter(x=>x!==id),contentConfirmed:false})}>Odłącz</button></div>)}
 <fieldset style={{minWidth:0,border:0,padding:0}}><legend>Dopuszczalne formaty według SWZ (ręczna weryfikacja)</legend><div className={styles.actions}>{OFFER_FORMATS.map(f=><label key={f}><input type="checkbox" checked={r.formats.includes(f)} onChange={e=>taskPatch(t.id,{formats:e.target.checked?[...r.formats,f]:r.formats.filter(x=>x!==f),contentConfirmed:false})}/> {f.toUpperCase()}</label>)}</div></fieldset>
 <label className={styles.field}>Odwołanie do zasady formatu w SWZ<input value={r.formatBasis} maxLength={300} onChange={e=>taskPatch(t.id,{formatBasis:e.target.value,contentConfirmed:false})}/></label>
 <label><input type="checkbox" checked={r.contentConfirmed} disabled={!r.files.length} onChange={e=>taskPatch(t.id,{contentConfirmed:e.target.checked})}/> Osobiście sprawdziłem zawartość przypisanych plików, wymagany zakres, aktualność i ewentualne podpisy.</label>
 {result?.ready?<p>Sprawdzono przypisane pliki dla tego wymogu.</p>:<ul>{result?.issues.map((s,i)=><li key={i}>{s}</li>)}</ul>}
 </>:<p>{t.stage==="review"?"Ustal obowiązek i etap w wykazie SWZ – blokuje zakończenie kontroli.":"Nie jest wymagany z ofertą według zapisanego wykazu."}</p>}
 </article>;})}
 {!!audit.unused.length&&<p className={styles.notice}>Nieprzypisane pliki: {audit.unused.map(f=>f.name).join(", ")}. Sprawdź zakres lub wybierz właściwy zestaw ponownie.</p>}
 <label><input type="checkbox" checked={confirmed} disabled={!files.length||!audit.required} onChange={e=>setConfirmed(e.target.checked)}/> Porównałem zapisany wykaz z całą aktualną SWZ, wyjaśnieniami i właściwą częścią. Wybrane pliki są dokładnie planowaną paczką.</label>
 <button className={styles.button} type="button" disabled={loading||!files.length} onClick={download}>Pobierz lokalny protokół JSON z SHA-256</button><small>Protokół może zawierać poufne nazwy i informacje. Nie jest automatycznie zapisywany ani wysyłany.</small>
 </div>;
}
export default function TenderOfferPackageAudit({checklist,documentKey,deadline,pending,onDocument}:Props){
 const [open,setOpen]=useState(false),book=readSwzTaskBook(checklist),current=swzBookCurrent(book,documentKey,deadline)&&pending===0&&!!book?.offerAnchor;
 return <section className={styles.panel} aria-label="Kontrola paczki ofertowej" style={{minWidth:0,maxWidth:"100%"}}><h3>Kontrola paczki ofertowej</h3><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij kontrolę":"Sprawdź pliki oferty"}</button>{open&&(current&&book?<Review key={book.recordedAt+":"+book.documentKey+":"+book.offerAnchor} book={book} onDocument={onDocument}/>:<p className={styles.notice}>Najpierw zapisz aktualny zweryfikowany wykaz dokumentów SWZ i potwierdzony termin ofert. Zmiana dokumentów, terminu lub oczekujące wyjaśnienia blokują kontrolę.</p>)}</section>;
}
