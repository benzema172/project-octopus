"use client";
import {useEffect,useRef,useState} from "react";
import {createProtocol,currentManifest,emptyProtocol,loadProtocol,pageExtraction,protocolKey,protocolSummary,registerPdf,reviewKinds,reviewOther,reviewPage,saveProtocol,sealProtocol,unsealProtocol,type CompletenessProtocol,type ProtocolRecord,type ReviewKind,type ReviewOutcome} from "@/lib/tenders/analysis-completeness";
import type {InventoryDocument} from "@/lib/tenders/document-inventory";
import type {DrawingBatch} from "@/lib/tenders/drawing-batch-index";
import {readLocalPdfPage,type LocalPdfPage} from "@/lib/tenders/local-pdf-preview";
import styles from "./TenderLoop.module.css";

type Props={scope:string;documentKey:string;procedureSource?:string|null;documents:readonly InventoryDocument[];drawingLibrary:readonly DrawingBatch[]};
const statusLabel={reviewed:"Sprawdzono",unreadable:"Nieczytelne",skipped:"Pominięto"};
const nativeLabel={ready:"Odczytano oznaczenia",partial:"Indeks częściowy",empty:"Brak tekstu natywnego",unavailable:"Odczyt niedostępny",deferred:"Odłożono"};
const ocrLabel:Record<string,string>={saved:"Zapisany wyciąg OCR",truncated:"Skrócony wyciąg OCR",ambiguous:"Niejednoznaczne wyciągi OCR"};
type Preview=LocalPdfPage&{url:string;path:string};
const errorText=(e:unknown)=>e instanceof Error?e.message:"Błąd protokołu.";
function download(p:CompletenessProtocol,key:string){
 const report={schema:1,method:"user_attested_attachment_and_page_review_not_automatic_technical_analysis",exportedAt:new Date().toISOString(),summary:protocolSummary(p,key),protocol:p};
 const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");
 a.href=url;a.download="TenderLoop-protokol-kompletnosci.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function Panel({scope,documentKey,procedureSource,documents,drawingLibrary}:Props){
 const [p,setP]=useState<CompletenessProtocol|null>(null),[pass,setPass]=useState(""),[repeat,setRepeat]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const [source,setSource]=useState(procedureSource??""),[list,setList]=useState(""),[manifestAttested,setManifestAttested]=useState(false),[editing,setEditing]=useState(false);
 const [path,setPath]=useState(""),[file,setFile]=useState<File|null>(null),[page,setPage]=useState("1"),[preview,setPreview]=useState<Preview|null>(null),[otherHash,setOtherHash]=useState<{path:string;name:string;sha:string}|null>(null);
 const [kind,setKind]=useState<ReviewKind>("tekst"),[outcome,setOutcome]=useState<ReviewOutcome>("reviewed"),[note,setNote]=useState(""),[checked,setChecked]=useState(false),[replace,setReplace]=useState(false),[zoom,setZoom]=useState(100);
 const unlocked=useRef<{record:ProtocolRecord;key:CryptoKey}|null>(null),alive=useRef(true),render=useRef<AbortController|null>(null),url=useRef("");
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;render.current?.abort();if(url.current)URL.revokeObjectURL(url.current);unlocked.current=null;};},[]);
 const active=p?.manifest?.entries.find(e=>e.path===path),current=p?currentManifest(p,documentKey):false,summary=p?protocolSummary(p,documentKey):null;
 const pdf=active?.file?.kind==="pdf"?active.file:null;
 const extracted=pdf&&preview&&preview.path===path&&preview.sha256===pdf.sha256?pageExtraction(pdf,drawingLibrary,documents,preview.page):null;
 const matchingOther=otherHash?.path===path&&otherHash.name===file?.name?otherHash:null;
 function clearPreview(){render.current?.abort();if(url.current)URL.revokeObjectURL(url.current);url.current="";setPreview(null);setOtherHash(null);setChecked(false);setNote("");setReplace(false);setZoom(100);}
 function changePath(value:string){clearPreview();setPath(value);setFile(null);setPage("1");setKind("tekst");setOutcome("reviewed");}
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setNotice("");try{await fn();}catch(e){if(alive.current)setNotice(errorText(e));}finally{if(alive.current)setBusy(false);}}
 async function unlock(){await run(async()=>{
  let record=await loadProtocol(scope);if(!record&&pass!==repeat)throw Error("Powtórz hasło przy pierwszym uruchomieniu.");
  const salt=record?.salt??crypto.getRandomValues(new Uint8Array(16)).buffer,key=await protocolKey(pass,salt);let next:CompletenessProtocol;
  if(record)next=await unsealProtocol(record,scope,key);else{next=emptyProtocol();record=await sealProtocol(scope,next,1,salt,key);await saveProtocol(record,0);}
  if(alive.current){unlocked.current={record,key};setP(next);setPass("");setRepeat("");setSource(next.manifest?.source??procedureSource??"");setList(next.manifest?.entries.map(e=>e.path).join("\n")??"");setEditing(!next.manifest);setManifestAttested(false);changePath(next.manifest?.entries[0]?.path??"");}
 });}
 async function persist(next:CompletenessProtocol){const old=unlocked.current;if(!old)throw Error("Odblokuj protokół.");
  const sealed=await sealProtocol(scope,next,old.record.rev+1,old.record.salt,old.key);await saveProtocol(sealed,old.record.rev);
  if(alive.current){unlocked.current={record:sealed,key:old.key};setP(next);}
 }
 function lock(){unlocked.current=null;setP(null);setPass("");setRepeat("");setList("");setSource(procedureSource??"");setEditing(false);setManifestAttested(false);changePath("");}
 async function confirmManifest(){await run(async()=>{const next=createProtocol(source.trim(),documentKey,list,manifestAttested);if(p?.manifest&&!window.confirm("Nowe potwierdzenie spisu rozpoczyna nową weryfikację. Pobierz dotychczasowy protokół przed zastąpieniem."))return;
  await persist(next);if(alive.current){setEditing(false);setManifestAttested(false);changePath(next.manifest!.entries[0].path);setNotice("Zapisano spis potwierdzony przez użytkownika. Sam spis nie oznacza odczytu.");}
 });}
 async function openFile(){await run(async()=>{
  if(!file||!p||!current||!active||file.name.normalize("NFC")!==path.split("/").at(-1))throw Error("Wybierz dokładny plik ze spisu.");
  const replacing=replace;clearPreview();setReplace(replacing);
  if(/\.pdf$/i.test(path)){
   const ctrl=new AbortController();render.current=ctrl;const next=await readLocalPdfPage(file,page,ctrl.signal,true);if(!alive.current||ctrl.signal.aborted)return;
   const updated=registerPdf(p,documentKey,path,next,replacing);await persist(updated);if(!alive.current)return;
   url.current=URL.createObjectURL(next.blob);setPreview({...next,path,url:url.current});
   const prior=updated.manifest!.entries.find(e=>e.path===path)?.file;
   const row=prior?.kind==="pdf"?prior.pages.find(r=>r.page===next.page):null;
   setKind(row?.kind??"tekst");setOutcome(row?.outcome??"reviewed");setNote(row?.note??"");setReplace(false);
   setNotice("Strona wyrenderowana lokalnie. Odczyt nie oznacza jeszcze sprawdzenia.");
  }else{
   if(file.size<1||file.size>10*1024*1024)throw Error("Maksymalnie 10 MiB na lokalny załącznik.");
   const bytes=await file.arrayBuffer(),digest=await crypto.subtle.digest("SHA-256",bytes),sha=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
   if(!alive.current)return;setOtherHash({path,name:file.name,sha});
   setNotice("Obliczono SHA-256. Ten format zweryfikuj samodzielnie poza podglądem; opisz sposób sprawdzenia.");
  }
 });}
 async function mark(){await run(async()=>{
  if(!p||!current||!active)throw Error("Nieaktualny protokół.");
  let next:CompletenessProtocol;
  if(/\.pdf$/i.test(path)){if(!preview||preview.path!==path||preview.page!==Number(page))throw Error("Otwórz tę stronę przed potwierdzeniem.");next=reviewPage(p,documentKey,path,preview,kind,outcome,note,checked);}
  else{if(!matchingOther)throw Error("Najpierw oblicz hash oryginału.");next=reviewOther(p,documentKey,path,matchingOther.name,matchingOther.sha,outcome,note,checked,replace);}
  await persist(next);if(alive.current){setChecked(false);setReplace(false);setNotice("Zapisano wynik weryfikacji. Status kompletności przeliczono.");}
 });}
 return <div className={styles.stack} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
 <p className={styles.notice}>Protokół lokalny, szyfrowany hasłem, osobny dla użytkownika, firmy i sprawy. Bez przesyłania oryginałów. Potwierdzenie dotyczy zakresu ręcznie zweryfikowanej dokumentacji, nie bezbłędności projektu ani automatycznej analizy AI. Utrata hasła lub danych przeglądarki oznacza utratę protokołu.</p>
 {!p?<><label className={styles.field}>Hasło protokołu (min. 12 znaków)<input type="password" autoComplete="off" maxLength={200} disabled={busy} value={pass} onChange={e=>setPass(e.target.value)}/></label>
 <label className={styles.field}>Powtórz hasło przy pierwszym uruchomieniu<input type="password" autoComplete="off" maxLength={200} disabled={busy} value={repeat} onChange={e=>setRepeat(e.target.value)}/></label>
 <button className={styles.primary} type="button" disabled={busy||pass.length<12} onClick={()=>void unlock()}>Odblokuj / utwórz protokół</button></>:<>
 <div className={styles.actions}><strong role="status">{summary?.complete?"Kompletność potwierdzona ręcznie":"Kompletność niepotwierdzona"}</strong><button className={styles.button} type="button" disabled={busy} onClick={lock}>Zablokuj</button>{p.manifest&&<button className={styles.button} type="button" disabled={busy} onClick={()=>download(p,documentKey)}>Pobierz protokół JSON</button>}</div>
 {p.manifest&&<><p className={styles.muted}>Spis potwierdzono: {p.manifest.confirmedAt.replace("T"," ").slice(0,16)} UTC. Nie sprawdza sam nowych dokumentów na platformie.</p>
 <a href={p.manifest.source} target="_blank" rel="noopener noreferrer">Otwórz potwierdzone źródło spisu ↗</a>
 {!current&&<p className={styles.notice}>Zmieniono zestaw zapisanych wersji lub brak pełnego inwentarza. Wcześniejszy protokół jest historyczny; potwierdź spis ponownie.</p>}
 <div className={styles.listItem}><strong>{summary?.reviewed}/{summary?.total} stron sprawdzonych · {summary?.rendered} wyrenderowanych · {summary?.nativeReady} z odczytanymi oznaczeniami · {summary?.pending} bez weryfikacji · {summary?.unreadable} nieczytelnych · {summary?.skipped} pominiętych</strong><p>{summary?.missing} plików bez zidentyfikowanego oryginału · {summary?.otherReviewed} innych plików zadeklarowanych jako sprawdzone · {summary?.otherBlocked} innych plików z brakiem.</p></div>
 {!!summary?.gaps.length&&<details><summary>Braki i pominięcia ({summary.gaps.length})</summary><ul>{summary.gaps.slice(0,100).map(g=><li key={g}>{g}</li>)}</ul>{summary.gaps.length>100&&<p>Pełna lista w eksporcie JSON.</p>}</details>}
 <button type="button" className={styles.button} disabled={busy} onClick={()=>{setEditing(!editing);setManifestAttested(false);}}> {editing?"Anuluj zmianę spisu":"Potwierdź nowy spis załączników"}</button></>}
 {editing&&<div className={styles.listItem}>
 <label className={styles.field}>Oficjalne źródło spisu (HTTPS)<input type="url" maxLength={2000} value={source} disabled={busy} onChange={e=>{setSource(e.target.value);setManifestAttested(false);}}/></label>
 <label className={styles.field}>Każdy aktualny załącznik w osobnym wierszu<textarea rows={6} maxLength={10040} value={list} disabled={busy} onChange={e=>{setList(e.target.value);setManifestAttested(false);}} placeholder={"SWZ.pdf\nProjekt.zip/Rzut.pdf\nPrzedmiar.xlsx"}/></label>
 <p className={styles.muted}>Uwzględnij zawartość ZIP, zmiany i wszystkie rysunki, nawet niepobrane. Maks. 40 plików, 200 stron/PDF i 2000 stron. Puste, powtórzone lub same archiwa nie wystarczą.</p>
 <label><input type="checkbox" checked={manifestAttested} disabled={busy} onChange={e=>setManifestAttested(e.target.checked)}/> Porównałem spis z aktualnym oficjalnym źródłem, w tym zawartość archiwów; nie pominąłem załączników.</label>
 <button type="button" className={styles.primary} disabled={busy||!manifestAttested||!source.trim()||!list.trim()||documentKey.startsWith("unknown:")} onClick={()=>void confirmManifest()}>Potwierdź spis (bez oznaczania odczytu)</button></div>}
 {current&&p.manifest&&!editing&&<>
 <label className={styles.field}>Załącznik do weryfikacji<select value={path} disabled={busy} onChange={e=>changePath(e.target.value)}>{p.manifest.entries.map(e=><option key={e.path} value={e.path}>{e.file?e.file.kind==="pdf"?e.file.pages.filter(r=>r.outcome==="reviewed").length+"/"+e.file.total:"Ręczna: "+statusLabel[e.file.outcome]:"Brak"} · {e.path}</option>)}</select></label>
 <label className={styles.field}>Oryginał ze spisu<input key={path} type="file" disabled={busy} accept={/\.pdf$/i.test(path)?".pdf":undefined} onChange={e=>{clearPreview();setFile(e.target.files?.[0]??null);}}/></label>
 {active?.file&&<p className={styles.muted}>SHA-256: {active.file.sha256}</p>}
 {active?.file&&<label><input type="checkbox" checked={replace} disabled={busy} onChange={e=>setReplace(e.target.checked)}/> Zezwalam na zmianę oryginału tego załącznika i utratę jego dotychczasowych potwierdzeń.</label>}
 {/\.pdf$/i.test(path)&&<>
 <label className={styles.field}>Strona PDF<input type="number" min={1} max={pdf?.total??200} value={page} disabled={busy} onChange={e=>{setPage(e.target.value);setChecked(false);}}/></label>
 {pdf&&<details><summary>Stan stron ({pdf.total})</summary><div className={styles.actions}>{Array.from({length:pdf.total},(_,i)=>{const r=pdf.pages.find(r=>r.page===i+1);return <button key={i} type="button" disabled={busy} aria-label={`Strona ${i+1}: ${r?statusLabel[r.outcome]:"bez weryfikacji"}`} className={styles.button} style={{borderColor:r?.outcome==="reviewed"?"#16a34a":r?"#f59e0b":undefined}} onClick={()=>{setPage(String(i+1));setChecked(false);}}>{i+1} {r?.outcome==="reviewed"?"✓":r?"!":"○"}</button>;})}</div></details>}</>}
 <button className={styles.button} type="button" disabled={busy||!file} onClick={()=>void openFile()}>{/\.pdf$/i.test(path)?"Otwórz dokładną stronę PDF":"Oblicz SHA-256 załącznika"}</button>
 {preview&&preview.path===path&&preview.page===Number(page)&&<div className={styles.stack}>
 <strong>Strona {preview.page}/{preview.total} · {extracted?.native?nativeLabel[extracted.native]:"Brak indeksu"}</strong>
 {extracted?.ocr&&<p className={styles.muted}>{ocrLabel[extracted.ocr]} — nie zastępuje kontroli całej strony.</p>}
 <label className={styles.field}>Powiększenie podglądu ({zoom}%)<input type="range" min={100} max={300} step={25} value={zoom} disabled={busy} onChange={e=>setZoom(Number(e.target.value))}/></label>
 <div style={{overflow:"auto",maxHeight:650,border:"1px solid #64748b",maxWidth:"100%"}}><img src={preview.url} alt={`Oryginał strony ${preview.page}`} style={{width:zoom+"%",maxWidth:"none",display:"block"}}/></div>
 <label className={styles.field}>Typ strony<select value={kind} disabled={busy} onChange={e=>{setKind(e.target.value as ReviewKind);setChecked(false);}}>{reviewKinds.map(k=><option key={k}>{k}</option>)}</select></label>
 </div>}
 {(matchingOther||preview&&preview.path===path&&preview.page===Number(page))&&<>
 {matchingOther&&<p className={styles.muted}>SHA-256: {matchingOther.sha}. Tego formatu aplikacja nie odczytała; deklaracja ręcznej kontroli poza aplikacją.</p>}
 <label className={styles.field}>Wynik weryfikacji<select value={outcome} disabled={busy} onChange={e=>{setOutcome(e.target.value as ReviewOutcome);setChecked(false);}}>{Object.entries(statusLabel).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
 <label className={styles.field}>{matchingOther?"Opisz sposób sprawdzenia lub brak":outcome==="reviewed"?"Uwagi (opcjonalne)":"Powód braku odczytu (min. 5 znaków)"}<textarea rows={2} maxLength={400} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);setChecked(false);}}/></label>
 <label><input type="checkbox" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/> {outcome==="reviewed"?"Sprawdziłem cały zakres tej strony / pliku, łącznie z tabelami i rysunkami.": "Potwierdzam, że ten zakres nie został w pełni zweryfikowany."}</label>
 <button className={styles.primary} type="button" disabled={busy||!checked||(matchingOther||outcome!=="reviewed")&&note.trim().length<5} onClick={()=>void mark()}>Zapisz wynik weryfikacji</button>
 </>}
 </>}
 </>}
 {notice&&<p role="status" className={styles.notice}>{notice}</p>}
 </div>;
}
export default function TenderAnalysisCompleteness(props:Props){
 const [open,setOpen]=useState(false);
 return <section className={styles.stack} aria-label="Protokół kompletności analizy"><h3>Protokół kompletności analizy</h3><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij protokół":"Otwórz protokół kompletności"}</button>{open?<Panel {...props}/>:<p className={styles.muted}>Spis oryginałów, kontrola każdej strony, nieczytelne tabele i pominięte rysunki. Nie deklaruj pełnej analizy na podstawie samych wyciągów.</p>}</section>;
}
