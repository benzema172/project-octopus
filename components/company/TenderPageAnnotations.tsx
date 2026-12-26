"use client";
import {useEffect,useRef,useState} from "react";
import {annotationKey,appendAnnotation,pdfRegionSource,readAnnotationRecord,regionFromPoints,samePdfRegionPage,sealAnnotationBook,sourceCurrent,storeAnnotationRecord,targetCurrent,unsealAnnotationBook,questionSnapshot,type AnnotationBook,type AnnotationRecord,type AnnotationSource,type AnnotationTarget,type PageAnnotation,type QuestionSnapshot} from "@/lib/tenders/page-annotations";
import {collectLocalDocumentPassages,type LocalDocumentPassage} from "@/lib/tenders/local-document-semantic";
import {chatDocumentVersion,type ChatDocument} from "@/lib/tenders/document-chat";
import {excerptLinkSource,linkRow,type ExcerptLinkSource} from "@/lib/tenders/reviewed-project-links";
import {drawingEstimateIndex,type DrawingEstimateIndex} from "@/lib/tenders/drawing-estimate-links";
import {readLocalPdfPage,type LocalPdfPage} from "@/lib/tenders/local-pdf-preview";
import {normalizedClick,type Point} from "@/lib/tenders/pdf-takeoff";
import styles from "./TenderLoop.module.css";

type Props={scope:string;workspaceId:string;tenderId:string;documentKey:string;revision:number;documents:readonly ChatDocument[];questions:readonly QuestionSnapshot[];onDocument:(id:string)=>void;onRow:(id:string,variants:string[])=>void;onQuestion:(q:QuestionSnapshot)=>void};
type Preview=LocalPdfPage&{url:string};
const fmt=(x:number)=>x.toLocaleString("pl-PL",{maximumFractionDigits:2});
const sourceName=(s:AnnotationSource)=>s.kind==="pdf_region"?s.name+" · strona "+s.page+"/"+s.total:s.title+" · v"+s.version+" · "+(s.pageLabel===null?"strona nieustalona":"str. "+s.pageLabel)+" · znak "+(s.offset+1);
const targetName=(t:AnnotationTarget)=>!t?"Bez odwołania":t.kind==="row"?`Pozycja ${t.row.reference??t.row.id} · ${t.row.label} · rew. ${t.revision}`:`Pytanie ${t.question.title||t.question.body.slice(0,100)} · v${t.question.version}`;
function currentPassages(docs:readonly ChatDocument[]){
 const seen=new Set<string>(),duplicates=new Set<string>();
 for(const d of docs){if(seen.has(d.id))duplicates.add(d.id);seen.add(d.id);}
 const grouped=new Map<string,ChatDocument[]>();
 for(const d of docs){const title=d.title.normalize("NFC").trim().replace(/\s+/gu," ").toLocaleLowerCase("pl-PL"),list=grouped.get(title)??[];list.push(d);grouped.set(title,list);}
 const current=[...grouped.values()].flatMap(list=>{
  if(list.some(d=>duplicates.has(d.id)||chatDocumentVersion(d)===null))return [];
  const max=Math.max(...list.map(d=>chatDocumentVersion(d)!)),latest=list.filter(d=>chatDocumentVersion(d)===max);return latest.length===1?latest:[];
 });
 return collectLocalDocumentPassages(current).passages;
}
function Panel({scope,workspaceId,tenderId,documentKey,revision,questions,onDocument,onRow,onQuestion,passages}:Props&{passages:readonly LocalDocumentPassage[]}){
 const [pass,setPass]=useState(""),[confirm,setConfirm]=useState(""),[book,setBook]=useState<AnnotationBook|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[index,setIndex]=useState<DrawingEstimateIndex|null>(null),[indexError,setIndexError]=useState("");
 const [mode,setMode]=useState<"pdf"|"excerpt">("pdf"),[file,setFile]=useState<File|null>(null),[page,setPage]=useState("1"),[pdf,setPdf]=useState<Preview|null>(null),[points,setPoints]=useState<Point[]>([]),[coords,setCoords]=useState(["","","",""]),[excerpt,setExcerpt]=useState<ExcerptLinkSource|null>(null),[anchorKey,setAnchorKey]=useState(""),[query,setQuery]=useState("");
 const [comment,setComment]=useState(""),[target,setTarget]=useState(""),[chosenTarget,setChosenTarget]=useState<AnnotationTarget>(null),[editId,setEditId]=useState<string|null>(null),[highlight,setHighlight]=useState<string|null>(null);
 const unlocked=useRef<{record:AnnotationRecord;key:CryptoKey}|null>(null),alive=useRef(true),render=useRef<AbortController|null>(null),url=useRef("");
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;render.current?.abort();if(url.current)URL.revokeObjectURL(url.current);unlocked.current=null;};},[]);
 const shownPassages=passages.filter(p=>[p.title,p.quote].join(" ").toLocaleLowerCase("pl-PL").includes(query.trim().toLocaleLowerCase("pl-PL"))).slice(0,80);
 const qOptions=questions.map(questionSnapshot).filter((q):q is QuestionSnapshot=>q!==null);
 const currentIndex=index?.valid&&index.revision===revision?index:null;
 const rOptions=currentIndex?.rows??[];
 const editable=editId?book?.annotations.find(a=>a.id===editId):null;
 const region=pdf&&points.length===2?regionFromPoints(points[0],points[1],pdf.geometry):null;
 const source:AnnotationSource|null=editable?.source??(mode==="pdf"?pdf&&region?pdfRegionSource(pdf,region):null:excerpt);
 const currentSource=source?sourceCurrent({source,documentKey:editable?.documentKey??anchorKey},documentKey,passages,pdf):"stale";
 const selectTarget=(value:string)=>{setTarget(value);if(value.startsWith("q:")){const q=qOptions.find(x=>x.id===value.slice(2));setChosenTarget(q?{kind:"question",question:q}:null);}else if(value.startsWith("r:")){const r=rOptions.find(x=>x.id===value.slice(2));setChosenTarget(r&&currentIndex?{kind:"row",revision:currentIndex.revision,row:linkRow(r)}:null);}else setChosenTarget(null);};
 const targetValid=(!target||!!chosenTarget)&&targetCurrent(chosenTarget,currentIndex,revision,qOptions);
 const active=!!book;
 useEffect(()=>{
  if(!active||revision<=0)return;const ctrl=new AbortController();
  fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"estimate"}),{signal:ctrl.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok||!b.estimates)throw Error("Nie odczytano wyceny.");const next=drawingEstimateIndex(b.estimates);if(!next.valid||next.revision!==revision)throw Error("Nie odczytano dokładnej rewizji wyceny.");if(!ctrl.signal.aborted){setIndex(next);setIndexError("");}}).catch(e=>{if(!ctrl.signal.aborted){setIndex(null);setIndexError(e instanceof Error?e.message:"Błąd wyceny.");}});
  return()=>ctrl.abort();
 },[active,revision,workspaceId,tenderId]);
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setNotice("");try{await fn();}catch(e){if(alive.current)setNotice(e instanceof Error?e.message:"Błąd adnotacji.");}finally{if(alive.current)setBusy(false);}}
 async function unlock(){await run(async()=>{
  let record=await readAnnotationRecord(scope);
  if(!record&&pass!==confirm)throw Error("Przy pierwszym uruchomieniu powtórz hasło.");
  const salt=record?.salt??crypto.getRandomValues(new Uint8Array(16)).buffer,key=await annotationKey(pass,salt);
  let next:AnnotationBook;
  if(record)next=await unsealAnnotationBook(record,scope,key);else{next={schema:1,annotations:[]};record=await sealAnnotationBook(scope,next,1,salt,key);await storeAnnotationRecord(record,0);}
  if(alive.current){unlocked.current={record,key};setBook(next);setPass("");setConfirm("");setNotice("Odblokowano lokalną książkę adnotacji.");}
 });}
 function clearDraft(){setEditId(null);setComment("");setTarget("");setChosenTarget(null);setPoints([]);setCoords(["","","",""]);setExcerpt(null);setAnchorKey("");setHighlight(null);}
 function lock(){unlocked.current=null;setBook(null);setPass("");setConfirm("");setIndex(null);setIndexError("");clearDraft();render.current?.abort();if(url.current)URL.revokeObjectURL(url.current);url.current="";setPdf(null);setFile(null);}
 async function openPdf(){if(!file)return;await run(async()=>{const ctrl=new AbortController();render.current?.abort();render.current=ctrl;const next=await readLocalPdfPage(file,page,ctrl.signal);if(!alive.current||ctrl.signal.aborted)return;if(url.current)URL.revokeObjectURL(url.current);url.current=URL.createObjectURL(next.blob);setPdf({...next,url:url.current});setPoints([]);setCoords(["","","",""]);setNotice("Oryginał odczytany lokalnie. Zaznacz dwa przeciwległe narożniki.");});}
 async function save(){await run(async()=>{
  if(!book||!unlocked.current||!source||currentSource!=="current"||!comment.trim()||target&&!chosenTarget||!targetCurrent(chosenTarget,currentIndex,revision,qOptions))throw Error("Sprawdź aktualność źródła, komentarza i odwołania.");
  const next=appendAnnotation(book,source,documentKey,comment,chosenTarget,editId),old=unlocked.current;
  const sealed=await sealAnnotationBook(scope,next,old.record.rev+1,old.record.salt,old.key);
  await storeAnnotationRecord(sealed,old.record.rev);
  if(alive.current){unlocked.current={record:sealed,key:old.key};setBook(next);clearDraft();setNotice("Zapisano nową wersję adnotacji wyłącznie w tej przeglądarce.");}
 });}
 function beginEdit(a:PageAnnotation){const v=a.versions.at(-1)!;setEditId(a.id);setComment(v.comment);setTarget(v.target?.kind==="row"?"r:"+v.target.row.id:v.target?.kind==="question"?"q:"+v.target.question.id:"");setChosenTarget(v.target);setHighlight(a.id);setMode(a.source.kind==="pdf_region"?"pdf":"excerpt");}
 function navigate(t:AnnotationTarget){if(!t||!targetCurrent(t,currentIndex,revision,qOptions))return;if(t.kind==="row")onRow(t.row.id,t.row.variants);else onQuestion(t.question);}
 const overlay=book?.annotations.filter(a=>a.source.kind==="pdf_region"&&samePdfRegionPage(a.source,pdf))??[];
 return <div className={styles.stack} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
 <p className={styles.notice}>Adnotacje i historia komentarzy są szyfrowane hasłem na tym urządzeniu, dla tego użytkownika, firmy i sprawy. Bez synchronizacji ani wysyłania pliku lub komentarzy do chmury. Utrata hasła lub wyczyszczenie danych przeglądarki oznacza utratę notatek. Wersje odnoszą się do dokładnego źródła, nie zmieniają wyceny ani pytań.</p>
 {!book?<><label className={styles.field}>Hasło adnotacji (min. 12 znaków)<input type="password" autoComplete="off" maxLength={200} disabled={busy} value={pass} onChange={e=>setPass(e.target.value)}/></label>
 <label className={styles.field}>Powtórz hasło przy pierwszym uruchomieniu<input type="password" autoComplete="off" maxLength={200} disabled={busy} value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
 <button type="button" className={styles.primary} disabled={busy||pass.length<12} onClick={()=>void unlock()}>Odblokuj / utwórz książkę adnotacji</button></>:<>
 <div className={styles.actions}><strong>{book.annotations.length}/100 adnotacji · {book.annotations.reduce((n,a)=>n+a.versions.length,0)}/300 wersji</strong><button className={styles.button} type="button" disabled={busy} onClick={lock}>Zablokuj książkę</button></div>
 {documentKey.startsWith("unknown:")&&<p className={styles.notice}>Nieustalony zestaw wersji dokumentów: zapis zablokowany.</p>}
 <label className={styles.field}>Źródło komentarza<select value={mode} disabled={!!editId||busy} onChange={e=>{setMode(e.target.value==="pdf"?"pdf":"excerpt");setHighlight(null);}}><option value="pdf">Obszar strony lokalnego PDF</option><option value="excerpt">Dokładny fragment zapisanego wyciągu</option></select></label>
 {mode==="pdf"?<div key="pdf-anchor" className={styles.stack}>
 <label className={styles.field}>Oryginalny lokalny PDF (maks. 10 MiB)<input type="file" accept=".pdf" disabled={busy} onChange={e=>setFile(e.currentTarget.files?.[0]??null)}/></label>
 <label className={styles.field}>Numer strony<input type="number" min={1} max={200} value={page} disabled={busy} onChange={e=>setPage(e.target.value)}/></label>
 <button className={styles.button} type="button" disabled={!file||busy} onClick={()=>void openPdf()}>Otwórz stronę do adnotacji</button>
 {pdf&&<section className={styles.stack} aria-label="Obszar strony"><small>{pdf.name} · strona {pdf.page}/{pdf.total} · SHA-256: {pdf.sha256}</small>
 <svg id="tender-annotation-page" role="img" aria-label="Wskaż dwa narożniki obszaru" viewBox={`0 0 ${pdf.geometry.width} ${pdf.geometry.height}`} style={{display:"block",width:"100%",height:"auto",cursor:editable?"default":"crosshair",border:"1px solid #9faab5"}} onClick={e=>{if(editable||busy)return;try{const pt=normalizedClick(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect(),pdf.geometry);if(points.length!==1||anchorKey!==documentKey){setAnchorKey(documentKey);setPoints([pt]);}else setPoints([points[0],pt]);}catch{setNotice("Punkt poza stroną.");}}}>
 <image href={pdf.url} width={pdf.geometry.width} height={pdf.geometry.height} pointerEvents="none"/>
 {overlay.map(a=>a.source.kind==="pdf_region"&&<rect key={a.id} x={a.source.region.x} y={a.source.region.y} width={a.source.region.w} height={a.source.region.h} fill={a.documentKey===documentKey?"#16a34a":"#d97706"} fillOpacity=".15" stroke={a.id===highlight?"#db2777":a.documentKey===documentKey?"#16a34a":"#d97706"} strokeWidth={a.id===highlight?4:2} vectorEffect="non-scaling-stroke" pointerEvents="none"/>)}
 {points.map((pt,i)=><circle key={i} cx={pt.x} cy={pt.y} r={Math.max(pdf.geometry.width,pdf.geometry.height)/150} fill="#db2777" pointerEvents="none"/>)}
 {region&&<rect x={region.x} y={region.y} width={region.w} height={region.h} stroke="#db2777" fill="#db2777" fillOpacity=".18" strokeWidth="2" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
 </svg><small>Zielone obszary mają zgodny zestaw wersji; pomarańczowe są historyczne. Różowy to wybór/podświetlenie. Dokładne SHA-256 strony musi się zgadzać.</small>
 {!editable&&<details><summary>Współrzędne ręczne (px rastra)</summary><div className={styles.stack}>{["X pierwszego narożnika","Y pierwszego narożnika","X drugiego narożnika","Y drugiego narożnika"].map((label,i)=><label className={styles.field} key={label}>{label}<input inputMode="decimal" value={coords[i]} onChange={e=>setCoords(v=>v.map((x,j)=>i===j?e.target.value:x))}/></label>)}<button type="button" className={styles.button} onClick={()=>{const vals=coords.map(x=>Number(x.replace(",",".")));if(coords.some(x=>!x.trim())||!regionFromPoints({x:vals[0],y:vals[1]},{x:vals[2],y:vals[3]},pdf.geometry)){setNotice("Sprawdź narożniki w granicach rastra (min. 3 × 3 px).");return;}setAnchorKey(documentKey);setPoints([{x:vals[0],y:vals[1]},{x:vals[2],y:vals[3]}]);}}>Zaznacz obszar</button></div></details>}
 {region&&<small>Obszar: X {fmt(region.x)}, Y {fmt(region.y)}, {fmt(region.w)} × {fmt(region.h)} px</small>}</section>}
 </div>:<div key="excerpt-anchor" className={styles.stack}><label className={styles.field}>Szukaj w wyciągach<input maxLength={100} value={query} onChange={e=>setQuery(e.target.value)} disabled={!!editId}/></label>
 <label className={styles.field}>Dokładny fragment<select value={excerpt?JSON.stringify(excerpt):""} disabled={!!editId} onChange={e=>{const p=shownPassages.find(p=>JSON.stringify(excerptLinkSource(p))===e.target.value);setExcerpt(p?excerptLinkSource(p):null);setAnchorKey(documentKey);}}><option value="">Wybierz zapisany fragment</option>{shownPassages.map(p=><option key={p.id} value={JSON.stringify(excerptLinkSource(p))}>{p.title} · {p.pageLabel===undefined?"znak "+(p.offset+1):"str. "+p.pageLabel} · {p.quote.slice(0,100)}</option>)}</select></label>
 {source?.kind==="stored_excerpt"&&<blockquote>{source.quote}</blockquote>}<small>Do 80 fragmentów w bieżącym wyniku wyszukiwania. Wybrany zapis zachowuje wersję i dokładny zakres znaków.</small></div>}
 {editable&&<p className={styles.notice}>Edytujesz komentarz do: {sourceName(editable.source)}. Nowa wersja nie nadpisze poprzedniej; nie zmienia źródła.</p>}
 <label className={styles.field}>Komentarz<textarea rows={3} maxLength={1000} value={comment} disabled={busy} onChange={e=>setComment(e.target.value)}/></label>
 <label className={styles.field}>Odwołanie (opcjonalne)<select value={target} disabled={busy} onChange={e=>selectTarget(e.target.value)}><option value="">Bez odwołania</option>{qOptions.map(q=><option value={"q:"+q.id} key={"q:"+q.id}>Pytanie: {q.title||q.body.slice(0,90)} · v{q.version}</option>)}{rOptions.map(r=><option key={"r:"+r.id} value={"r:"+r.id}>Pozycja: {r.reference||r.id} · {r.label}</option>)}</select></label>
 {!targetValid&&<p className={styles.notice}>Wybrane odwołanie nie jest aktualne. Wybierz ponownie aktualną pozycję lub pytanie albo brak odwołania. <button type="button" className={styles.button} onClick={()=>selectTarget(target)}>Sprawdź aktualną wersję odwołania</button></p>}
 {revision>0&&!currentIndex&&<small>{indexError||"Wczytuję aktualną wycenę; odwołania do pozycji chwilowo niedostępne."}</small>}
 <div className={styles.actions}><button type="button" className={styles.primary} disabled={busy||currentSource!=="current"||!comment.trim()||!targetValid} onClick={()=>void save()}>{editId?"Zapisz kolejną wersję":"Zapisz adnotację"}</button>{editId&&<button type="button" className={styles.button} onClick={clearDraft}>Anuluj edycję</button>}</div>
 <h4>Adnotacje i historia wersji</h4>
 {book.annotations.map(a=>{const v=a.versions.at(-1)!,state=sourceCurrent(a,documentKey,passages,pdf),current=targetCurrent(v.target,currentIndex,revision,qOptions);return <article className={styles.documentSemanticCitation} key={a.id}>
 <strong>{sourceName(a.source)}</strong><small>{state==="current"?"Aktualne źródło":state==="unopened"?"Otwórz dokładny oryginał i stronę":"Historyczne / zmienione źródło"} · v{v.version}</small>
 <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{v.comment}</p><small>{targetName(v.target)}{v.target&&!current?" · odwołanie nieaktualne lub nieodczytane":""}</small>
 <div className={styles.actions}>{a.source.kind==="stored_excerpt"&&state==="current"&&<button type="button" className={styles.button} onClick={()=>onDocument((a.source as {documentId:string}).documentId)}>Przejdź do cytatu</button>}
 {a.source.kind==="pdf_region"&&samePdfRegionPage(a.source,pdf)&&<button type="button" className={styles.button} onClick={()=>{setHighlight(a.id);document.getElementById("tender-annotation-page")?.scrollIntoView({block:"start"});}}>Podświetl obszar</button>}
 {v.target&&current&&<button type="button" className={styles.button} onClick={()=>navigate(v.target)}>Otwórz odwołanie</button>}
 <button type="button" className={styles.button} disabled={busy||state!=="current"} onClick={()=>beginEdit(a)}>Dodaj wersję komentarza</button></div>
 <details><summary>Historia ({a.versions.length})</summary>{a.versions.map(h=><div key={h.version} style={{borderTop:"1px solid #b8c5d233",paddingTop:6,overflowWrap:"anywhere"}}><small>v{h.version} · {new Date(h.createdAt).toLocaleString("pl-PL")}</small><p style={{whiteSpace:"pre-wrap"}}>{h.comment}</p><small>{targetName(h.target)}</small></div>)}</details></article>})}
 </>}
 {notice&&<p role="status">{notice}</p>}
 </div>;
}
export default function TenderPageAnnotations(props:Props){
 const [open,setOpen]=useState(false);
 return <section className={styles.documentSemanticPanel} aria-label="Adnotacje na konkretnym fragmencie"><header className={styles.documentSemanticHeader}><div><h3>Adnotacje na rysunkach i cytatach</h3><p>Wersjonowane komentarze do dokładnego obszaru lub fragmentu.</p></div></header><button type="button" className={styles.button} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Zamknij i zablokuj adnotacje":"Otwórz adnotacje lokalne"}</button>{open&&<Panel {...props} passages={currentPassages(props.documents)}/>}</section>;
}
