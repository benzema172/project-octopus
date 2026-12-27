"use client";
import {useEffect,useLayoutEffect,useCallback,useMemo,useRef,useState} from 'react';
import {buildDrawingMatcher,drawingEstimateIndex,type DrawingEstimateIndex,type DrawingPageEvidence,type DrawingLabels,type DrawingMatch,type DrawingLabel} from '@/lib/tenders/drawing-estimate-links';
import {drawingLinkSource,savedOcrLabels,exactDrawingSource,cachedReviewedDrawingPage,type DrawingLinkSource} from '@/lib/tenders/reviewed-project-links';
import {approvedForSource,reviewedDrawingMatches,ProjectLinkApproval,ProjectLinkStatus} from './TenderReviewedProjectLinks';
import type {ProjectLinkController} from './useReviewedProjectLinks';
import {DrawingHotspot,DrawingMatchRows,DrawingMeasurementLinks,drawingComparison} from './TenderDrawingLinks';
import {makeCrossRowNavigation,navAtRevision,cachedCandidateDrawingPage,type CrossRowNavigation} from '../../lib/tenders/project-navigation';
import {drawingLabelCitation,drawingLabelKey,OCR_MIN_REVIEW_CONFIDENCE,validOcrRotation,type OcrRotation} from '@/lib/tenders/drawing-ocr-layout';
import {readLocalDrawingOcr} from '@/lib/tenders/local-drawing-ocr';
import TenderDrawingBatchIndex from './TenderDrawingBatchIndex';
import type {DrawingBatch} from '@/lib/tenders/drawing-batch-index';
import {readLocalPdfPage,type LocalPdfPage} from '@/lib/tenders/local-pdf-preview';
import {calibrate,makeTakeoffRow,manualCorrection,measure,normalizedClick,validatePoint,quantityNumber,MAX_POINTS,MAX_ROWS,type Calibration,type MeasureKind,type Point,type TakeoffRow} from '@/lib/tenders/pdf-takeoff';
import styles from './TenderLoop.module.css';
import s from './TenderPdfTakeoff.module.css';
type Mode=MeasureKind|'calibration';
const color=(k:Mode)=>k==='length'?'#0284c7':k==='area'?'#16a34a':k==='count'?'#d97706':'#db2777';
const points=(p:Point[])=>p.map(x=>`${x.x},${x.y}`).join(' ');
const format=(n:number)=>n.toLocaleString('pl-PL',{maximumFractionDigits:4});
function show(q:TakeoffRow){return `${format(q.correction?.value??q.calculated)} ${q.unit}`;}
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function Drawing({p,kind,id,draft=false,marker}:{p:Point[];kind:Mode;id?:number;draft?:boolean;marker:number}){
 return <g pointerEvents="none" stroke={color(kind)} strokeWidth={2} vectorEffect="non-scaling-stroke" opacity={draft?.95:.82}>
  {kind==='area'&&p.length>=3?<polygon points={points(p)} fill={color(kind)} fillOpacity=".15" strokeDasharray={draft?'6 4':undefined} vectorEffect="non-scaling-stroke"/>:kind!=='count'&&p.length>1&&<polyline points={points(p)} strokeDasharray={draft?'6 4':undefined} fill="none" vectorEffect="non-scaling-stroke"/>}
  {p.map((x,i)=><circle key={i} cx={x.x} cy={x.y} r={marker} fill={color(kind)} stroke="#fff" vectorEffect="non-scaling-stroke"/>)}
  {id!==undefined&&p[0]&&<text x={p[0].x+marker*1.6} y={Math.max(marker*4,p[0].y-marker*1.5)} fontSize={marker*3.3} fill={color(kind)} stroke="#fff" strokeWidth={marker*.26} paintOrder="stroke">{id}</text>}
 </g>;
}
type Props={workspaceId:string;tenderId:string;estimateRevision:number;documentKey:string;projectMap?:ProjectLinkController;requested?:DrawingLinkSource|null;cachedPages?:DrawingPageEvidence[];cachedLibrary?:DrawingBatch[];onLibraryChange?:(library:DrawingBatch[])=>void;onDrawingEvidence?:(page:DrawingPageEvidence)=>void;onCrossRow?:(nav:CrossRowNavigation)=>void;returnRow?:CrossRowNavigation|null;onPdfDraftChange?:(dirty:boolean)=>void};
function Viewer({workspaceId,tenderId,estimateRevision,documentKey,projectMap,requested,onDrawingEvidence,cachedLibrary,onLibraryChange,onCrossRow,returnRow,onPdfDraftChange}:Props){
 const [file,setFile]=useState<File|null>(null),[page,setPage]=useState(String(requested?.page??1)),[doc,setDoc]=useState<(LocalPdfPage&{url:string})|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[notice,setNotice]=useState(''),[mode,setMode]=useState<Mode>('calibration'),[draft,setDraft]=useState<Point[]>([]),[c,setC]=useState<Calibration|null>(null),[known,setKnown]=useState(''),[unit,setUnit]=useState<'m'|'cm'|'mm'>('m'),[reference,setReference]=useState(''),[label,setLabel]=useState(''),[correction,setCorrection]=useState(''),[reason,setReason]=useState(''),[rows,setRows]=useState<TakeoffRow[]>([]),[zoom,setZoom]=useState(100),[xText,setXText]=useState(''),[yText,setYText]=useState(''),[editId,setEditId]=useState<number|null>(null),[editValue,setEditValue]=useState(''),[editReason,setEditReason]=useState('');
 const [index,setIndex]=useState<DrawingEstimateIndex|null>(null),[estimateError,setEstimateError]=useState(''),[estimateRefresh,setEstimateRefresh]=useState(0),[inspect,setInspect]=useState(false),[drawingText,setDrawingText]=useState(''),[drawingSelection,setDrawingSelection]=useState<string|null>(null),[pinnedLabel,setPinnedLabel]=useState<string|null>(null),[choices,setChoices]=useState<Record<number,{revision:number;rowId:string;confirmed:boolean}>>({});
 const [batchBusy,setBatchBusy]=useState(false);
 const [labelMode,setLabelMode]=useState<'native'|'ocr'>(requested?.kind==='pdf_ocr'?'ocr':'native'),[rotation,setRotation]=useState<OcrRotation>(requested?.label.ocr?.rotation??0),[ocrResults,setOcrResults]=useState<Partial<Record<OcrRotation,DrawingLabels>>>({}),[ocrBusy,setOcrBusy]=useState(false),[ocrNotice,setOcrNotice]=useState('');
 const lookup=useMemo(()=>buildDrawingMatcher(index??{revision:0,valid:false,rows:[]}),[index]);
 const savedMap=projectMap?.list??null;
 const savedOcr=useMemo(()=>savedOcrLabels(savedMap,index?.revision??0,documentKey,doc),[savedMap,index,documentKey,doc]);
 const ocrResult=ocrResults[rotation];
 const availableOcr=useMemo(()=>{const byKey=new Map(savedOcr.map(l=>[drawingLabelKey(l),l]));for(const l of ocrResult?.labels??[])if(!byKey.has(drawingLabelKey(l)))byKey.set(drawingLabelKey(l),l);return [...byKey.values()];},[savedOcr,ocrResult]);
 const getMatches=useMemo(()=>{return (labels:NonNullable<LocalPdfPage['drawingLabels']>['labels'])=>!doc?[]:labels.map(label=>({label,matches:reviewedDrawingMatches(savedMap,index?.revision??0,documentKey,doc,label,index?.rows??[],lookup(label.text))})).filter(l=>l.matches.length);},[doc,lookup,savedMap,index,documentKey]);
 const nativeMatches=useMemo(()=>getMatches(doc?.drawingLabels?.labels??[]),[getMatches,doc]);
 const ocrMatches=useMemo(()=>getMatches(availableOcr),[getMatches,availableOcr]);
 const labels=labelMode==='ocr'?ocrMatches:nativeMatches;
 const selected=useMemo(()=>(labelMode==='ocr'?availableOcr:doc?.drawingLabels?.labels??[]).find(l=>drawingLabelKey(l)===drawingSelection),[labelMode,availableOcr,doc,drawingSelection]);
 const evidenceLabels=useMemo(()=>[...nativeMatches.slice(0,100),...ocrMatches.slice(0,100)],[nativeMatches,ocrMatches]);
 const currentIndex=index?.valid===true&&index.revision>=estimateRevision;
 const manualMatches=useMemo(()=>selected&&doc?reviewedDrawingMatches(savedMap,index?.revision??0,documentKey,doc,selected,index?.rows??[],lookup(drawingText)):lookup(drawingText),[lookup,drawingText,selected,doc,savedMap,index,documentKey]);
 const measureMatches=useMemo(()=>new Map(rows.map(q=>[q.id,lookup(q.label,q.unit)])),[rows,lookup]);
 useEffect(()=>{
  if(!doc||!currentIndex||!index||!onDrawingEvidence)return;
  onDrawingEvidence({documentKey,revision:index.revision,sha256:doc.sha256,name:doc.name,page:doc.page,total:doc.total,geometry:doc.geometry,blob:doc.blob,labels:evidenceLabels});
 },[doc,currentIndex,index,evidenceLabels,documentKey,onDrawingEvidence]);
 const active=useRef<AbortController|null>(null),url=useRef(''),nextId=useRef(1),alive=useRef(true);
 useEffect(()=>{
  const ctrl=new AbortController();
  const url='/api/company/tenders?'+new URLSearchParams({workspaceId,tenderId,format:'estimate'});
  fetch(url,{signal:ctrl.signal,cache:'no-store'}).then(async r=>{const b=await r.json();if(!r.ok||!b.estimates)throw Error('Nie udało się odczytać zapisanej wyceny.');const next=drawingEstimateIndex(b.estimates);if(!next.valid||next.revision<estimateRevision)throw Error('Brak aktualnej poprawnej rewizji kosztorysu.');if(!ctrl.signal.aborted){setIndex(next);setEstimateError('');}}).catch(e=>{if(!ctrl.signal.aborted){setIndex(null);setEstimateError(e instanceof Error?e.message:'Błąd kosztorysu.');}});
  return()=>ctrl.abort();
 },[workspaceId,tenderId,estimateRevision,estimateRefresh]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();active.current=null;if(url.current)URL.revokeObjectURL(url.current);};},[]);
 function reset(){if(url.current)URL.revokeObjectURL(url.current);url.current='';setDoc(null);setDraft([]);setC(null);setRows([]);setMode('calibration');setLabel('');setCorrection('');setReason('');setKnown('');setReference('');setEditId(null);setChoices({});setDrawingText('');setDrawingSelection(null);setPinnedLabel(null);setInspect(false);setXText('');setYText('');nextId.current=1;setNotice('');setOcrResults({});setOcrNotice('');setOcrBusy(false);setLabelMode(requested?.kind==='pdf_ocr'?'ocr':'native');setRotation(requested?.label.ocr?.rotation??0);}
 const unsaved=!!c||rows.length>0||draft.length>0||editId!==null;
 useLayoutEffect(()=>{onPdfDraftChange?.(unsaved);return()=>onPdfDraftChange?.(false);},[unsaved,onPdfDraftChange]);
 function guardReset(message='Zmiana pliku lub strony usunie niezapisane lokalne pomiary. Najpierw możesz pobrać dowód JSON i obraz. Kontynuować?'){return !unsaved||window.confirm(message);}
 const crossReady=!!onCrossRow&&index?.valid===true&&index.revision===estimateRevision&&estimateRevision>0&&!documentKey.startsWith('unknown:');
 function openMatch(match:DrawingMatch,label?:DrawingLabel){if(!crossReady||!index||!onCrossRow||busy||batchBusy)return;const source=doc&&label?drawingLinkSource(doc,label):undefined;const nav=makeCrossRowNavigation(match.row,index.revision,documentKey,source,match.kind==='user_reviewed'?'reviewed':'candidate');if(!nav){setNotice('Nie można potwierdzić dokładnego odwołania. Sprawdź bieżącą rewizję i źródło.');return;}if(!onPdfDraftChange&&!guardReset('Przejście do kosztorysu zamknie niezapisane pomiary lokalne. Najpierw możesz pobrać JSON i obraz. Kontynuować?'))return;onCrossRow(nav);}
 function returnToRow(){if(!returnRow||!onCrossRow||busy||batchBusy||!navAtRevision(returnRow,estimateRevision,documentKey))return;if(!onPdfDraftChange&&!guardReset('Powrót do kosztorysu zamknie niezapisane pomiary lokalne. Kontynuować?'))return;onCrossRow(returnRow);}
 async function open(pageOverride?:number,expectedSha?:string,targetLabel?:string){
  if(!file||active.current||batchBusy||!guardReset())return;
  const pageToOpen=pageOverride===undefined?page:String(pageOverride);if(pageOverride!==undefined)setPage(pageToOpen);
  reset();setBusy(true);setLoading(true);setNotice('Odczytuję lokalnie stronę PDF…');
  const controller=new AbortController();active.current=controller;
  try{const p=await readLocalPdfPage(file,pageToOpen,controller.signal,true);if(controller.signal.aborted)return;url.current=URL.createObjectURL(p.blob);setDoc({...p,url:url.current});setLabelMode(requested?.kind==='pdf_ocr'&&p.sha256===requested.sha256&&p.page===requested.page?'ocr':'native');
   if(expectedSha&&p.sha256!==expectedSha){setNotice('Otwarty PDF różni się od indeksowanego oryginału. Nie przenosimy oznaczenia.');}
   else if(requested&&!targetLabel){
    const l=requested.kind==="pdf_text"?p.drawingLabels?.labels.find(label=>exactDrawingSource(requested,p,label)):savedOcrLabels(savedMap,index?.revision??0,documentKey,p).find(label=>exactDrawingSource(requested,p,label));
    if(l){const key=drawingLabelKey(l);setLabelMode(requested.kind==="pdf_ocr"?"ocr":"native");setInspect(true);setDrawingText(l.text);setDrawingSelection(key);setPinnedLabel(key);setNotice('Otworzono dokładne oznaczenie zapisanej strony.');}
    else setNotice('Nie odtworzono dokładnego oznaczenia zapisanej strony. Sprawdź SHA, numer i geometrię oryginału.');
   }
   else if(targetLabel){const match=p.drawingLabels?.labels.find(l=>drawingLabelKey(l)===targetLabel);if(match){setLabelMode('native');setInspect(true);setDrawingText(match.text);setDrawingSelection(targetLabel);setPinnedLabel(targetLabel);setNotice('Otworzono dokładne oznaczenie z indeksu. Sprawdź jego źródło przed zatwierdzeniem.');}else setNotice('Nie odtworzono dokładnego oznaczenia z indeksu. Sprawdź stronę ręcznie.');}
   else setNotice('Wskaż dwa końce znanego wymiaru albo wybierz licznik symboli.');}
  catch(e){if(!controller.signal.aborted)setNotice(e instanceof Error?e.message:'Błąd PDF.');}
  finally{if(active.current===controller){active.current=null;setBusy(false);setLoading(false);}}
 }
 function chooseLabelMode(mode:'native'|'ocr'){setLabelMode(mode);setPinnedLabel(null);setDrawingSelection(null);setDrawingText('');}
 async function runOcr(){
  if(!doc||active.current||busy||batchBusy)return;
  if(ocrResult?.status==='ready'){chooseLabelMode('ocr');setInspect(true);setOcrNotice('Korzystam z wcześniejszego odczytu tej strony i orientacji.');return;}
  chooseLabelMode('ocr');setBusy(true);setOcrBusy(true);setOcrNotice('Rozpoznaję tekst i jego położenie lokalnie (polski + angielski)…');
  const controller=new AbortController();active.current=controller;
  try{
   const result=await readLocalDrawingOcr(doc.blob,doc.geometry,rotation,controller.signal);
   if(controller.signal.aborted)return;
   setOcrResults(prev=>({...prev,[rotation]:result}));setInspect(true);
   setOcrNotice(result.status==='unavailable'?'Nie udało się odczytać geometrii OCR. Zmień orientację lub użyj opisu ręcznego.':result.labels.length?'Odczytano '+result.labels.length+' linii OCR; '+result.labels.filter(l=>(l.ocr?.confidence??0)<OCR_MIN_REVIEW_CONFIDENCE).length+' poniżej progu przeglądu.':'Brak rozpoznanych linii. Zmień orientację lub użyj legendy ręcznie.');
  }catch(e){if(!controller.signal.aborted)setOcrNotice(e instanceof Error?e.message:'Błąd lokalnego OCR.');}
  finally{if(active.current===controller){active.current=null;setBusy(false);setOcrBusy(false);}}
 }
 function add(p:Point){
  if(!doc||busy)return;
  try{p=validatePoint(p,doc.geometry);if(draft.length>=(mode==='calibration'?2:MAX_POINTS))throw Error('Osiągnięto limit punktów. Cofnij ostatni lub zatwierdź pomiar.');
   if(draft.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<1))throw Error('Punkt już zaznaczony lub bliższy niż 1 piksel.');
   setDraft([...draft,p]);setNotice('');
  }catch(e){setNotice(e instanceof Error?e.message:'Błąd punktu.');}
 }
 function choose(k:Mode){setInspect(false);setMode(k);if(k==='calibration'){setKnown('');setReference('');}setDraft([]);setLabel('');setCorrection('');setReason('');setNotice('');}
 function applyCalibration(){
  if(!doc)return;
  try{const cal=calibrate(doc.geometry,draft,known,unit,reference);setC(cal);setDraft([]);setMode('length');setNotice('Kalibracja zastosowana dla następnych pomiarów. Zapisane wcześniej wyniki pozostają bez zmian.');}
  catch(e){setNotice(e instanceof Error?e.message:'Błąd kalibracji.');}
 }
 let preview:ReturnType<typeof measure>|null=null;
 if(doc&&mode!=='calibration')try{preview=measure(doc.geometry,mode,draft,c);}catch{}
 function save(){
  if(!doc||mode==='calibration')return;
  try{if(rows.length>=MAX_ROWS)throw Error('Limit 40 pozycji na sesję. Pobierz dowód lub usuń wybraną pozycję.');const result=measure(doc.geometry,mode,draft,c);
   const item=makeTakeoffRow(nextId.current,label,result,manualCorrection(correction,reason,mode));nextId.current++;setRows([...rows,item]);setDraft([]);setLabel('');setCorrection('');setReason('');setNotice('Dodano lokalny pomiar. Nie zmieniono kosztorysu.');
  }catch(e){setNotice(e instanceof Error?e.message:'Błąd pomiaru.');}
 }
 function edit(q:TakeoffRow){setEditId(q.id);setEditValue(q.correction?String(q.correction.value):'');setEditReason(q.correction?.reason??'');}
 function applyEdit(q:TakeoffRow){try{const fix=manualCorrection(editValue,editReason,q.kind);setRows(rows.map(r=>r.id===q.id?{...r,correction:fix}:r));setEditId(null);setChoices(x=>({...x,[q.id]:{revision:0,rowId:'',confirmed:false}}));setNotice('Zmieniono ręczną korektę; wynik z rysunku zachowany.');}catch(e){setNotice(e instanceof Error?e.message:'Błąd korekty.');}}
 function exportDrawingLinks(){
  if(!doc||!currentIndex||!index)return;
  const data={version:1,method:'local_drawing_candidates_not_confirmed_scope',source:{name:doc.name,sha256:doc.sha256,page:doc.page,total:doc.total,geometry:doc.geometry},documentKey,estimateRevision:index.revision,labelMode,labels:labels.slice(0,100),partial:(labelMode==='ocr'?ocrResult?.status:doc.drawingLabels?.status)!=='ready'||labels.length>100};
  download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),`TenderLoop-powiazania-${doc.sha256.slice(0,12)}-s${doc.page}-r${index.revision}.json`);
 }
 function exportJson(){
  if(!doc||!rows.length)return;
  const {name,page,total,sha256,geometry}=doc;
  const data={version:1,method:'manual_raster_takeoff_not_verified_boq',exportedAt:new Date().toISOString(),source:{name,page,total,sha256,geometry},coordinates:'rendered raster pixels from top-left; converted to original paper points for calibration',warning:'Manual single-scale approximation; verify dimension, local scale, drawing distortion and scope. No automatic cost estimate change.',measurements:rows,estimateLinks:currentIndex?{revision:index.revision,method:"local_candidate_matching_user_review",comparisons:rows.flatMap(q=>{const choice=choices[q.id],m=measureMatches.get(q.id)?.find(x=>x.row.id===choice?.rowId);const cmp=m&&choice?.revision===index.revision?drawingComparison(q,m.row,index.revision,choice.confirmed):null;return cmp?[cmp]:[];})}:null};
  download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),`TenderLoop-pomiary-${sha256.slice(0,12)}-s${page}.json`);
 }
 async function exportImage(){
  if(!doc||!rows.length||busy)return;
  setBusy(true);let bitmap:ImageBitmap|undefined;const canvas=document.createElement('canvas');
  try{bitmap=await createImageBitmap(doc.blob);if(!alive.current)return;
   const g=doc.geometry;if(bitmap.width!==g.width||bitmap.height!==g.height)throw Error('Niezgodna geometria obrazu.');
   canvas.width=Math.max(g.width,720);canvas.height=g.height+80;const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('Brak obsługi Canvas.');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0);const r=Math.max(2,Math.min(g.width,g.height)/180);
   const draw=(p:Point[],k:Mode,id?:number)=>{ctx.strokeStyle=color(k);ctx.fillStyle=color(k);ctx.lineWidth=Math.max(2,r/2);if(k!=='count'&&p.length>1){ctx.beginPath();ctx.moveTo(p[0].x,p[0].y);p.slice(1).forEach(t=>ctx.lineTo(t.x,t.y));if(k==='area')ctx.closePath();ctx.stroke();}p.forEach(t=>{ctx.beginPath();ctx.arc(t.x,t.y,r,0,2*Math.PI);ctx.fill();});if(id!==undefined){ctx.font=`bold ${Math.max(12,r*3.3)}px sans-serif`;ctx.strokeStyle='#fff';ctx.lineWidth=3;const x=Math.min(g.width-20,p[0].x+r*1.6),y=Math.max(16,p[0].y-r);ctx.strokeText(String(id),x,y);ctx.fillText(String(id),x,y);}};
   const calibrations=new Set<string>();for(const row of rows){if(row.calibration){const key=JSON.stringify(row.calibration);if(!calibrations.has(key)){calibrations.add(key);draw(row.calibration.points,'calibration');}}draw(row.points,row.kind,row.id);}
   ctx.fillStyle='#111827';ctx.font='14px sans-serif';ctx.fillText(`Strona ${doc.page}/${doc.total} · pomiary ręczne · numery pozycji w pliku JSON`,10,g.height+20);ctx.fillText('SHA-256: '+doc.sha256,10,g.height+40);ctx.fillText('Niebieski długość | zielony powierzchnia | pomarańczowy licznik | różowy skala',10,g.height+60);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));if(!alive.current)return;if(!blob)throw Error('Nie udało się utworzyć obrazu.');download(blob,`TenderLoop-pomiary-${doc.sha256.slice(0,12)}-s${doc.page}.png`);setNotice('Obraz gotowy do pobrania. Szczegóły wartości i korekt zawiera JSON.');
  }catch(e){if(alive.current)setNotice(e instanceof Error?e.message:'Błąd obrazu.');}
  finally{bitmap?.close();canvas.width=canvas.height=1;if(alive.current)setBusy(false);}
 }
 const marker=doc?Math.max(2,Math.min(doc.geometry.width,doc.geometry.height)/180):2;
 return <div className={s.root}>
 {returnRow&&<div className={styles.toolbar}>{navAtRevision(returnRow,estimateRevision,documentKey)?<button type="button" className={styles.button} disabled={busy||batchBusy} onClick={returnToRow}>← Wróć do pozycji kosztorysu</button>:<p role="status">Rewizja lub dokumenty uległy zmianie. Powrót do starej pozycji niedostępny.</p>}</div>}
 <p className={styles.notice}>Ręczne pomiary na wybranym rysunku PDF. Skala wyłącznie ze wskazanego znanego wymiaru, nie z rozmiaru kartki ani powiększenia. Kalibracja obowiązuje dla jednego widoku o jednakowej skali; zweryfikuj zniekształcenia skanu i rzeczywisty zakres. Wyniki są pomocnicze. Nic nie trafia automatycznie do kosztorysu ani na serwer.</p>
 {requested&&<p className={styles.notice}>Oczekiwany oryginał: {requested.name} · strona {requested.page}/{requested.total} · SHA-256 {requested.sha256}. Wybierz ten sam PDF. {doc&&(doc.sha256!==requested.sha256||doc.page!==requested.page)?'Wybrany dokument lub strona różni się od zapisanego powiązania. Nie pokazujemy starego dowodu jako aktualnego.':''}</p>}
 <div className={s.grid}><label className={styles.field}>PDF (maks. 10 MiB)<input type="file" accept=".pdf,application/pdf" disabled={busy||batchBusy} onChange={e=>{setFile(e.currentTarget.files?.[0]??null);}}/></label><label className={styles.field}>Strona (1–200)<input type="number" min={1} max={200} step={1} value={page} disabled={busy||batchBusy} onChange={e=>setPage(e.target.value)}/></label></div>
 <div className={styles.actions}><button type="button" className={styles.primary} onClick={()=>void open()} disabled={!file||busy||batchBusy}>Otwórz rysunek do pomiarów</button>{loading&&busy&&<button type="button" onClick={()=>{active.current?.abort();setNotice('Anulowano.');}}>Anuluj</button>}</div>
 {notice&&<p role="status">{notice}</p>}
 <TenderDrawingBatchIndex doc={doc} file={file} index={index} documentKey={documentKey} map={projectMap} disabled={busy} onBusyChange={setBatchBusy} onOpenPage={(n,sha,key)=>void open(n,sha,key)} cachedLibrary={cachedLibrary} onLibraryChange={onLibraryChange}/>
 {doc&&<>
  <p className={s.wrap}><strong>{doc.name} · strona {doc.page}/{doc.total}</strong><br/><small>SHA-256: {doc.sha256} · raster {doc.geometry.width} × {doc.geometry.height} px</small></p>
  <div className={s.modes}>{([['calibration','Kalibracja'],['length','Długość'],['area','Powierzchnia'],['count','Licznik symboli']] as const).map(([k,name])=><button type="button" key={k} className={styles.button} aria-pressed={mode===k} style={{borderColor:color(k),background:mode===k?color(k):undefined,color:mode===k?'white':undefined}} disabled={busy} onClick={()=>choose(k)}>{name}</button>)}</div>
  {c?<p>Kalibracja: {format(c.knownMetres)} m · {c.reference} (tylko kolejny pomiar).</p>:<p className={styles.notice}>Bez kalibracji można liczyć symbole; długość i powierzchnia wymagają znanego wymiaru.</p>}
  <label className={styles.field}>Powiększenie: {zoom}%<input type="range" min={100} max={400} step={25} value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label>
  <section className={s.card}><h3>Oznaczenia rysunku ↔ kosztorys</h3>
   <div className={styles.actions}><button type="button" className={styles.button} aria-pressed={inspect} onClick={()=>{setInspect(v=>!v);setPinnedLabel(null);}}>{inspect?'Wróć do pomiarów':'Włącz podgląd oznaczeń'}</button><button type="button" className={styles.button} onClick={()=>{setIndex(null);setChoices({});setEstimateError('');setEstimateRefresh(v=>v+1);}}>Odśwież zapisaną rewizję</button><button type="button" className={styles.button} disabled={!currentIndex||!labels.length} onClick={exportDrawingLinks}>Pobierz mapę kandydatów JSON</button></div>
   {estimateError?<p role="alert">{estimateError}</p>:!currentIndex?<p role="status">Wczytuję aktualną zapisaną rewizję…</p>:<p>Rewizja {index.revision||'brak'} · {index.rows.length} pozycji · {labels.length} oznaczeń z kandydatami na tej stronie.</p>}
   <small>{doc.drawingLabels?.status==='ready'?'Odczytano położenie warstwy tekstowej PDF (może zawierać błędy lub niewidoczny OCR).':doc.drawingLabels?.status==='partial'?'Warstwa tekstowa odczytana częściowo.':doc.drawingLabels?.status==='empty'?'Brak pozycjonowanego tekstu (skan lub symbole).':'Pozycjonowanie tekstu niedostępne.'} Tylko bieżąca strona i zapisana wycena. Do 8 ostatnich obrazów w pamięci karty; trwałe są wyłącznie powiązania wyraźnie zatwierdzone. Możesz pobrać mapę kandydatów. Nie odczytujemy automatycznie geometrii materiału, legend graficznych ani całego projektu. W trybie podglądu kliknięcie oznaczenia nie dodaje punktu.</small>
   {labels.length>100&&<small>Na rysunku pokazano pierwszych 100 dopasowanych oznaczeń. Dalsze można sprawdzić opisem.</small>}
   <div className={s.card}><h3>OCR skanów i oznaczeń</h3><small>Tekst i położenie linii rozpoznawane przez Tesseract lokalnie z widocznego rastra. Obrót dotyczy tylko odczytu, współrzędne wracają do oryginalnego rysunku. Wynik może mylić oznaczenia; poniżej 60% nie zatwierdzamy powiązania OCR. Nie jest to analiza grafiki ani całego projektu.</small>
    <div className={styles.actions}><button type="button" className={styles.button} aria-pressed={labelMode==='native'} disabled={busy} onClick={()=>chooseLabelMode('native')}>Warstwa tekstowa PDF</button><button type="button" className={styles.button} aria-pressed={labelMode==='ocr'} disabled={busy} onClick={()=>{chooseLabelMode('ocr');setInspect(true);}}>Oznaczenia OCR ({availableOcr.length})</button></div>
    <label className={styles.field}>Obrót do odczytu OCR<select value={rotation} disabled={busy||batchBusy} onChange={e=>{const n=Number(e.target.value);if(validOcrRotation(n)){setRotation(n);chooseLabelMode('ocr');setOcrNotice('');}}}>{[0,90,180,270].map(n=><option key={n} value={n}>{n}° zgodnie z ruchem wskazówek</option>)}</select></label>
    <div className={styles.actions}><button type="button" className={styles.primary} disabled={busy||batchBusy} onClick={()=>void runOcr()}>{ocrResult?.status==='ready'?'Pokaż wcześniejszy odczyt OCR':'Odczytaj lokalnie OCR'}</button>{ocrBusy&&<button type="button" className={styles.button} onClick={()=>{active.current?.abort();setOcrNotice('Anulowano odczyt OCR.');}}>Anuluj OCR</button>}</div>
    {ocrNotice&&<p role="status">{ocrNotice}</p>}
    {ocrResult?.status==='partial'&&<small>Wynik częściowy: nie pokazujemy wszystkich linii. Sprawdź źródło.</small>}
    {savedOcr.length>0&&<p>{savedOcr.length} zapisanych oznaczeń OCR tego oryginału przywrócono według SHA i geometrii bez ponownego rozpoznawania.</p>}
   </div>
   <label className={styles.field}>Opis z legendy / oznaczenie ręczne<input maxLength={200} value={drawingText} onChange={e=>{setDrawingText(e.target.value);setDrawingSelection(null);}} placeholder="np. płytki podłogowe gres"/></label>
   {currentIndex&&drawingText.trim().length>=2&&<><p>{selected?drawingLabelCitation(selected)+' · strona '+doc.page:'Opis wpisany ręcznie; nie jest potwierdzonym cytatem PDF.'}</p><DrawingMatchRows matches={manualMatches} revision={index.revision} onOpenRow={crossReady?m=>openMatch(m,selected):undefined}/>{selected&&projectMap&&<div className={s.card}><strong>Zapisz powiązanie wybranego oznaczenia</strong><small>Tekst, strona, współrzędne, hash i ID pozycji zostaną zapisane w firmowej mapie. Nie przesyłamy obrazu ani PDF.</small>{manualMatches.map(m=>{const source=drawingLinkSource(doc,selected);return <div key={m.row.id} className={s.matchRow}><span>{m.row.label} · {m.row.quantity} {m.row.unit}</span><ProjectLinkApproval map={projectMap} row={m.row} source={source} revision={index.revision} documentKey={documentKey} approved={approvedForSource(projectMap,index.revision,documentKey,m.row,source)}/></div>})}<ProjectLinkStatus map={projectMap}/></div>}</>}
  </section>
  <div className={s.scroll}><svg role="img" aria-label="Rysunek do pomiarów; alternatywnie dodaj współrzędne poniżej" className={s.drawing} viewBox={`0 0 ${doc.geometry.width} ${doc.geometry.height}`} style={{width:`${zoom}%`}} onClick={e=>{if(inspect)return;try{add(normalizedClick(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect(),doc.geometry));}catch(err){setNotice(err instanceof Error?err.message:'Błąd punktu.');}}}>
   <image href={doc.url} width={doc.geometry.width} height={doc.geometry.height} preserveAspectRatio="none"/>
   {c&&<Drawing p={c.points} kind="calibration" marker={marker}/>}
   {rows.map(q=><Drawing key={q.id} p={q.points} kind={q.kind} id={q.id} marker={marker}/>)}
   <Drawing p={draft} kind={mode} draft marker={marker}/>
   {inspect&&currentIndex&&labels.slice(0,100).map(entry=><DrawingHotspot key={index.revision+":"+drawingLabelKey(entry.label)} entry={entry} revision={index.revision} pinned={pinnedLabel===drawingLabelKey(entry.label)} otherPinned={pinnedLabel!==null&&pinnedLabel!==drawingLabelKey(entry.label)} onOpenRow={crossReady?m=>openMatch(m,entry.label):undefined} onClose={()=>setPinnedLabel(p=>p===drawingLabelKey(entry.label)?null:p)} onSelect={()=>{const key=drawingLabelKey(entry.label);setPinnedLabel(key);setDrawingText(entry.label.text);setDrawingSelection(key);}}/>)}
  </svg></div>
  <p>{draft.length} punktów · {mode==='calibration'?'wskaż 2 skrajne punkty wymiaru':mode==='area'?'obrysuj w kolejności; ostatni bok zamykamy automatycznie':mode==='length'?'zaznacz kolejne odcinki trasy':'kliknij każdy symbol raz'}</p>
  <details className={s.card}><summary>Dodaj współrzędne ręcznie (px rastra)</summary><div className={s.grid}><label className={styles.field}>X (0–{doc.geometry.width})<input value={xText} onChange={e=>setXText(e.target.value)} inputMode="decimal"/></label><label className={styles.field}>Y (0–{doc.geometry.height})<input value={yText} onChange={e=>setYText(e.target.value)} inputMode="decimal"/></label></div><button type="button" className={styles.button} disabled={busy} onClick={()=>{try{add({x:quantityNumber(xText),y:quantityNumber(yText)});}catch(e){setNotice(e instanceof Error?e.message:'Błąd punktu.');}}}>Dodaj punkt</button></details>
  <div className={styles.actions}><button className={styles.button} type="button" disabled={!draft.length||busy} onClick={()=>setDraft(draft.slice(0,-1))}>Cofnij punkt</button><button type="button" disabled={!draft.length||busy} onClick={()=>setDraft([])}>Wyczyść punkty</button></div>
  {mode==='calibration'?<section className={s.card}><h3>Znany wymiar</h3><div className={s.grid}><label className={styles.field}>Wartość z rysunku<input inputMode="decimal" value={known} onChange={e=>setKnown(e.target.value)}/></label><label className={styles.field}>Jednostka<select value={unit} onChange={e=>setUnit(e.target.value as typeof unit)}><option>m</option><option>cm</option><option>mm</option></select></label></div><label className={styles.field}>Odwołanie do wymiaru<input value={reference} maxLength={300} placeholder="np. oś A–B, wymiar 5,00 m" onChange={e=>setReference(e.target.value)}/></label><button type="button" disabled={draft.length!==2||busy} className={styles.primary} onClick={applyCalibration}>Zatwierdź kalibrację</button></section>:<section className={s.card}><h3>Nowa pozycja pomiarowa</h3><p>Wynik z rysunku: <strong>{preview?`${format(preview.calculated)} ${preview.unit}`:'—'}</strong></p><label className={styles.field}>Opis pozycji / brak w przedmiarze<input maxLength={200} value={label} onChange={e=>setLabel(e.target.value)} placeholder="np. dodatkowy odcinek rury DN100"/></label><div className={s.grid}><label className={styles.field}>Korekta ręczna (opcjonalna, w jednostce wyniku)<input value={correction} inputMode="decimal" onChange={e=>setCorrection(e.target.value)}/></label><label className={styles.field}>Uzasadnienie korekty<input value={reason} maxLength={300} onChange={e=>setReason(e.target.value)}/></label></div><button className={styles.primary} type="button" disabled={busy||!label.trim()||!preview||rows.length>=MAX_ROWS} onClick={save}>Dodaj pomiar</button>{draft.length>=(mode==='count'?1:mode==='length'?2:3)&&!preview&&<p className={styles.notice}>Nieprawidłowy obrys, brak kalibracji lub nieprawidłowe punkty. Popraw przed zatwierdzeniem.</p>}</section>}
  <section className={s.card}><h3>Pomiary lokalne {rows.length}/{MAX_ROWS}</h3>{rows.map(q=><article key={q.id} className={s.row}><strong style={{color:color(q.kind)}}>#{q.id} {q.label} · {show(q)}</strong><small>Obliczone: {format(q.calculated)} {q.unit}{q.correction?` · korekta: ${q.correction.reason}`:''}{q.calibration?` · skala: ${format(q.calibration.knownMetres)} m, ${q.calibration.reference}`:''}</small>
   {currentIndex&&<DrawingMeasurementLinks measurement={q} matches={measureMatches.get(q.id)??[]} revision={index.revision} onOpenRow={crossReady?m=>openMatch(m):undefined} selection={choices[q.id]?.revision===index.revision?choices[q.id]:undefined} onSelection={selection=>{if(selection.confirmed&&Object.entries(choices).some(([id,c])=>Number(id)!==q.id&&c.confirmed&&c.revision===index.revision&&c.rowId===selection.rowId)){setNotice("Inny pomiar już potwierdzono jako cały zakres tej pozycji. Nie potwierdzamy pełnego zakresu dwukrotnie.");return;}setChoices(x=>({...x,[q.id]:{...selection,revision:index.revision}}));}}/> }
   {editId===q.id?<div className={s.grid}><label className={styles.field}>Korekta<input value={editValue} inputMode="decimal" onChange={e=>setEditValue(e.target.value)}/></label><label className={styles.field}>Uzasadnienie<input value={editReason} maxLength={300} onChange={e=>setEditReason(e.target.value)}/></label><button type="button" onClick={()=>applyEdit(q)}>Zapisz korektę</button><button type="button" onClick={()=>setEditId(null)}>Anuluj</button></div>:<div className={styles.actions}><button type="button" disabled={busy} onClick={()=>edit(q)}>Skoryguj</button><button type="button" disabled={busy} onClick={()=>{if(window.confirm('Usunąć ten lokalny pomiar?'))setRows(rows.filter(r=>r.id!==q.id));}}>Usuń</button></div>}</article>)}
   <div className={styles.actions}><button type="button" className={styles.primary} disabled={!rows.length||busy} onClick={exportJson}>Pobierz dowód JSON</button><button type="button" className={styles.button} disabled={!rows.length||busy} onClick={()=>void exportImage()}>Pobierz oznaczony rysunek PNG</button></div><small>Pobierz oba pliki przed zamknięciem panelu. Rysunek powiązany numerami z pomiarami, SHA-256 i stroną dokumentu.</small>
  </section>
 </>}
 </div>;
}
function CachedDrawingPreview({page,source,candidate=false}:{page:DrawingPageEvidence;source:DrawingLinkSource;candidate?:boolean}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  let alive=true;
  void createImageBitmap(page.blob).then(image=>{
   try{const c=ref.current;if(!alive||!c||image.width!==page.geometry.width||image.height!==page.geometry.height)return;const ctx=c.getContext("2d");if(!ctx)return;c.width=image.width;c.height=image.height;ctx.drawImage(image,0,0);ctx.strokeStyle="#2563eb";ctx.lineWidth=Math.max(2,image.width/450);const l=source.label;ctx.strokeRect(l.x,l.y,l.w,l.h);}
   finally{image.close();}
  }).catch(()=>{});
  return()=>{alive=false;};
 },[page,source]);
 return <section className={s.card} aria-label="Dokładna zapamiętana strona rysunku"><strong>{candidate?"Kandydat · niezapisane powiązanie":"Strona z bieżącej sesji"} · {source.name} · {source.page}/{source.total}</strong><small>Rewizja {page.revision} · SHA-256 {source.sha256} · {source.label.text}</small><canvas ref={ref} className={s.cachedPage} width={1} height={1} role="img" aria-label={"Zapamiętany rysunek, zaznaczone oznaczenie: "+source.label.text}/><small>Podgląd wcześniej odczytanej strony, bez ponownego przesyłania. Aby kontynuować pomiary, wybierz ten sam oryginalny PDF poniżej.</small></section>;
}
export default function TenderPdfTakeoff(props:Props){
 const [open,setOpen]=useState(!!props.requested);
 const dirty=useRef(false);
 const reportDirty=useCallback((value:boolean)=>{dirty.current=value;props.onPdfDraftChange?.(value);},[props.onPdfDraftChange]);
 const requested=props.requested;
 const reviewed=cachedReviewedDrawingPage(props.projectMap?.list??null,props.estimateRevision,props.documentKey,requested,props.cachedPages??[]);
 const cached=reviewed??cachedCandidateDrawingPage(props.returnRow??undefined,props.estimateRevision,props.documentKey,requested,props.cachedPages??[]);
 return <details id="tender-pdf-takeoff" open={open} className={styles.listItem+" "+s.viewerPanel} onToggle={e=>{if(e.target!==e.currentTarget)return;const node=e.currentTarget;if(!node.open&&dirty.current&&!window.confirm("Zwinięcie panelu usunie niezapisane lokalne pomiary. Kontynuować?")){node.open=true;setOpen(true);return;}setOpen(node.open);}}><summary>Pomiary 2D na rysunku PDF · długość, powierzchnia, symbole</summary>{open&&<>{cached&&requested&&<CachedDrawingPreview page={cached} source={requested} candidate={!reviewed}/>}<Viewer {...props} onPdfDraftChange={props.onPdfDraftChange?reportDirty:undefined}/></>}</details>;
}
