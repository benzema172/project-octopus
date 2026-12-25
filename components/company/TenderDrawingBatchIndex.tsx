"use client";
import {useEffect,useMemo,useRef,useState} from 'react';
import {batchPages,mergeDrawingLibrary,unreadBatchPages,type DrawingBatch,type IndexedDrawingPage} from '@/lib/tenders/drawing-batch-index';
import {readLocalDrawingBatch} from '@/lib/tenders/local-drawing-batch';
import {buildDrawingMatcher,type DrawingLabel,type DrawingEstimateIndex} from '@/lib/tenders/drawing-estimate-links';
import {drawingLabelKey} from '@/lib/tenders/drawing-ocr-layout';
import type {LocalPdfPage} from '@/lib/tenders/local-pdf-preview';
import {DrawingMatchRows} from './TenderDrawingLinks';
import {reviewedDrawingMatches} from './TenderReviewedProjectLinks';
import type {ProjectLinkController} from './useReviewedProjectLinks';
import s from './TenderPdfTakeoff.module.css';
import styles from './TenderLoop.module.css';
const statusLabels={ready:'Odczytany',partial:'Częściowy',empty:'Brak tekstu — OCR',unavailable:'Niedostępny',deferred:'Odłożony — limit'};
const plain=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').replace(/ł/gi,'l').toLowerCase();
function download(batch:DrawingBatch){const data={version:1,method:'native_pdf_label_index_not_verified_scope',source:{name:batch.name,sha256:batch.sha256,total:batch.total},pages:batch.pages};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='TenderLoop-indeks-'+batch.sha256.slice(0,12)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function BatchLabel({label,page,batch,index,lookup,documentKey,map,onOpen,blocked}:{label:DrawingLabel;page:IndexedDrawingPage;batch:DrawingBatch;index:DrawingEstimateIndex|null;lookup:ReturnType<typeof buildDrawingMatcher>;documentKey:string;map?:ProjectLinkController;onOpen:()=>void;blocked:boolean}){
 const [open,setOpen]=useState(false);
 const list=map?.list??null;
 const matches=useMemo(()=>!open||!index?.valid||!page.geometry?[]:reviewedDrawingMatches(list,index.revision,documentKey,{sha256:batch.sha256,page:page.page,total:batch.total,geometry:page.geometry},label,index.rows,lookup(label.text)),[open,index,page,batch.sha256,batch.total,label,lookup,documentKey,list]);
 return <details className={s.card} onToggle={e=>setOpen(e.currentTarget.open)}><summary>{label.text}</summary>{open&&<><small>Tekst PDF, znaki {label.start}–{label.end} · strona {page.page}. Kandydaci z odczytu, nie automatyczne zatwierdzenie.</small><DrawingMatchRows matches={matches} revision={index?.revision??0}/><button type="button" className={styles.button} disabled={blocked} onClick={onOpen}>Otwórz oznaczenie na stronie {page.page}</button></>}</details>;
}
export default function TenderDrawingBatchIndex({doc,file,index,documentKey,map,disabled,onBusyChange,onOpenPage,cachedLibrary,onLibraryChange}:{doc:LocalPdfPage|null;file:File|null;index:DrawingEstimateIndex|null;documentKey:string;map?:ProjectLinkController;disabled:boolean;onBusyChange:(value:boolean)=>void;onOpenPage:(page:number,sha:string,labelKey?:string)=>void;cachedLibrary?:DrawingBatch[];onLibraryChange?:(library:DrawingBatch[])=>void}){
 const [localCache,setLocalCache]=useState<DrawingBatch[]>([]),[range,setRange]=useState<{sha:string;from:string;to:string}|null>(null),[selected,setSelected]=useState<{sha:string;page:number}|null>(null),[query,setQuery]=useState(''),[limit,setLimit]=useState(25),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const cache=cachedLibrary??localCache;
 const store=(next:DrawingBatch[])=>{if(onLibraryChange)onLibraryChange(next);else setLocalCache(next);};
 const active=useRef<AbortController|null>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();active.current=null;onBusyChange(false);};},[onBusyChange]);
 const current=doc?cache.find(b=>b.sha256===doc.sha256&&b.total===doc.total)??null:null;
 const lookup=useMemo(()=>buildDrawingMatcher(index??{revision:0,valid:false,rows:[]}),[index]);
 const from=doc&&range?.sha===doc.sha256?range.from:'1',to=doc&&range?.sha===doc.sha256?range.to:String(Math.min(24,doc?.total??24));
 const page=selected?.sha===doc?.sha256?current?.pages.find(p=>p.page===selected?.page):undefined;
 const queryKey=plain(query.trim());
 const foundPages=useMemo(()=>current?.pages.filter(p=>!queryKey||p.labels.some(l=>plain(l.text).includes(queryKey)))??[],[current,queryKey]);
 const foundLabels=useMemo(()=>page?.labels.filter(l=>!queryKey||plain(l.text).includes(queryKey))??[],[page,queryKey]);
 if(!doc)return null; // component remains mounted while another page is loaded
 const opened=doc;
 async function run(){
  if(!file||!doc||disabled||active.current)return;
  let pages:number[];try{pages=unreadBatchPages(current,doc.sha256,batchPages(from,to,doc.total));}catch(e){setNotice(e instanceof Error?e.message:'Błąd zakresu.');return;}
  if(!pages.length){setNotice('Ten zakres już zindeksowano. Nie uruchamiam ponownego odczytu.');return;}
  const ctrl=new AbortController();active.current=ctrl;setBusy(true);onBusyChange(true);setNotice('Odczytuję lokalnie '+pages.length+' stron w jednym otwarciu PDF…');
  try{
   const next=await readLocalDrawingBatch(file,pages,{sha256:doc.sha256,total:doc.total},ctrl.signal);
   if(ctrl.signal.aborted)return;
   const merged=mergeDrawingLibrary(cache,next);
   if(!merged){setNotice('Limit indeksu sesji (8 plików / 64 strony / 6000 oznaczeń / 250 tys. znaków). Poprzedni indeks zachowano; pobierz go lub wyczyść i wybierz mniejszy zakres.');return;}
   store(merged);setNotice('Zindeksowano '+next.pages.length+' stron z rozróżnieniem braków i limitów. Dane nie są zatwierdzonymi powiązaniami.');
  }catch(e){if(!ctrl.signal.aborted)setNotice(e instanceof Error?e.message:'Błąd indeksu.');}
  finally{if(active.current===ctrl){active.current=null;if(alive.current){setBusy(false);onBusyChange(false);}}}
 }
 const count=(status:IndexedDrawingPage['status'])=>current?.pages.filter(p=>p.status===status).length??0;
 return <section className={s.card} aria-label="Indeks wielu stron rysunku"><h3>Indeks wielu stron PDF</h3><small>Otwarty plik: {doc.name} · SHA-256 {doc.sha256}. Indeks dotyczy otwartego pliku, zmień plik przez „Otwórz rysunek do pomiarów”.</small>
  <p>Jedno lokalne otwarcie pliku na maks. 24 strony; bez renderowania całych obrazów i bez OCR. Tekst i położenie zapisane w pamięci otwartej karty przetargu, także przy przejściu między jej zakładkami, niezależnie od rewizji kosztorysu. Dopasowania są przeliczane względem aktualnej zapisanej wyceny tylko przy otwarciu oznaczenia; nie trzeba ponownie odczytywać gotowych stron.</p>
  <small>Brak tekstu w skanie nie jest brakiem robót; otwórz stronę i uruchom lokalny OCR. Indeks nie jest automatycznie zatwierdzaną mapą.</small>
  <div className={s.grid}><label className={styles.field}>Indeks od strony<input type="number" min={1} max={doc.total} value={from} disabled={busy||disabled} onChange={e=>setRange({sha:opened.sha256,from:e.target.value,to})}/></label><label className={styles.field}>Indeks do strony<input type="number" min={1} max={doc.total} value={to} disabled={busy||disabled} onChange={e=>setRange({sha:opened.sha256,from,to:e.target.value})}/></label></div>
  <div className={styles.actions}><button type="button" className={styles.primary} disabled={!file||busy||disabled} onClick={()=>void run()}>Zindeksuj wybrane strony</button>{busy&&<button type="button" className={styles.button} onClick={()=>{active.current?.abort();setNotice('Anulowano. Poprzedni indeks zachowano.');}}>Anuluj indeks</button>}<button type="button" className={styles.button} disabled={!current||busy} onClick={()=>{if(current)download(current);}}>Pobierz indeks JSON</button><button type="button" className={styles.button} disabled={!current||busy} onClick={()=>{if(window.confirm('Wyczyścić lokalny indeks? Zatwierdzone powiązania pozostają w mapie.')){store(cache.filter(b=>b.sha256!==opened.sha256));setSelected(null);setNotice('Wyczyszczono lokalny indeks tego pliku.');}}}>Wyczyść indeks</button></div>
  {notice&&<p role="status">{notice}</p>}
  {cache.length>0&&<><small>W pamięci tej karty: {cache.length} plików · {cache.reduce((n,b)=>n+b.pages.length,0)} stron · {cache.reduce((n,b)=>n+b.pages.reduce((m,p)=>m+p.labels.length,0),0)} oznaczeń. Wybierz wcześniej otwarty PDF według SHA, aby wrócić do jego indeksu.</small><details className={s.card}><summary>Indeksowane pliki w tej sesji</summary>{cache.map(b=><div key={b.sha256} className={s.matchRow}><strong>{b.name}</strong><small>{b.pages.length}/{b.total} stron · SHA-256 {b.sha256}</small></div>)}</details></>}
  {current&&<><strong>Indeks: {current.pages.length}/{doc.total} stron · {current.pages.reduce((n,p)=>n+p.labels.length,0)} oznaczeń.</strong><small>Odczytane {count('ready')} · częściowe {count('partial')} · bez tekstu {count('empty')} · niedostępne {count('unavailable')} · odłożone {count('deferred')} · poza indeksem {doc.total-current.pages.length}.</small>
   <label className={styles.field}>Szukaj oznaczenia na zindeksowanych stronach<input value={query} maxLength={150} onChange={e=>{setQuery(e.target.value);setLimit(25);}} placeholder="np. płytki, DN100"/></label>
   <label className={styles.field}>Wybierz zindeksowaną stronę<select value={page?.page??''} onChange={e=>{setSelected(e.target.value?{sha:opened.sha256,page:Number(e.target.value)}:null);setLimit(25);}}><option value="">Wybierz stronę</option>{foundPages.map(p=><option key={p.page} value={p.page}>s. {p.page} · {statusLabels[p.status]} · {p.labels.length} ozn.</option>)}</select></label>
   {foundPages.length===0&&<p>Brak oznaczenia w tym indeksie; strony bez tekstu i poza indeksem wymagają osobnego sprawdzenia.</p>}
   {page&&<><div className={styles.actions}><button type="button" className={styles.button} disabled={busy||disabled} onClick={()=>onOpenPage(page.page,opened.sha256)}>Otwórz stronę {page.page}</button></div><p>{statusLabels[page.status]} · {foundLabels.length} oznaczeń{query.trim()?' po filtrowaniu':''}.</p>
    {foundLabels.slice(0,limit).map(label=><BatchLabel key={drawingLabelKey(label)} label={label} page={page} batch={current} index={index} lookup={lookup} documentKey={documentKey} map={map} blocked={busy||disabled} onOpen={()=>onOpenPage(page.page,opened.sha256,drawingLabelKey(label))}/>)}
    {foundLabels.length>limit&&<button className={styles.button} type="button" onClick={()=>setLimit(n=>n+25)}>Pokaż kolejne {Math.min(25,foundLabels.length-limit)}</button>}
   </>}
  </>}
 </section>;
}
