"use client";
import {useEffect,useMemo,useRef,useState} from 'react';
import {findProjectPassages,reverseDrawingEvidence,type DrawingPageEvidence,type DrawingCostRow,type DrawingLabel} from '@/lib/tenders/drawing-estimate-links';
import {drawingLabelCitation,drawingLabelKey} from '@/lib/tenders/drawing-ocr-layout';
import {currentProjectLinks,exactDrawingSource,excerptLinkSource,drawingLinkSource,sameLinkRow,type DrawingLinkSource,type ProjectLinkSource} from '@/lib/tenders/reviewed-project-links';
import {approvedForSource,ProjectLinkApproval,ProjectLinkStatus,reviewedSourceName} from './TenderReviewedProjectLinks';
import type {ProjectLinkController} from './useReviewedProjectLinks';
import {makeCrossRowNavigation,type CrossRowNavigation} from '../../lib/tenders/project-navigation';
import type {LocalDocumentSelection} from '@/lib/tenders/local-document-semantic';
import s from './TenderPdfTakeoff.module.css';
import base from './TenderLoop.module.css';
import TenderProjectAiEvidence from './TenderProjectAiEvidence';
function Crop({page,label}:{page:DrawingPageEvidence;label:DrawingLabel}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  let active=true;
  void createImageBitmap(page.blob).then(img=>{
   try{
    if(!active||!ref.current||img.width!==page.geometry.width||img.height!==page.geometry.height)return;
    const c=ref.current,pad=Math.max(15,label.h*2),x=Math.max(0,Math.floor(label.x-pad)),y=Math.max(0,Math.floor(label.y-pad)),w=Math.min(img.width-x,Math.ceil(label.x+label.w+pad-x)),h=Math.min(img.height-y,Math.ceil(label.y+label.h+pad-y));
    if(w<=0||h<=0)return;c.width=w;c.height=h;const ctx=c.getContext('2d');if(!ctx)return;
    ctx.drawImage(img,x,y,w,h,0,0,w,h);ctx.strokeStyle='#0284c7';ctx.lineWidth=2;ctx.strokeRect(label.x-x,label.y-y,label.w,label.h);
   }finally{img.close();}
  }).catch(()=>{});
  return()=>{active=false;};
 },[page,label]);
 return <canvas ref={ref} width={1} height={1} className={s.reverseCrop} role="img" aria-label={'Fragment rysunku: '+label.text}/>;
}
export default function TenderEstimateProjectPeek({row,revision,pages,documentKey,documents,dirty,onDocument,projectMap,onDrawing,onCrossSource}:{row:DrawingCostRow;revision:number;pages:DrawingPageEvidence[];documentKey:string;documents:LocalDocumentSelection;dirty:boolean;onDocument?:(id:string)=>void;projectMap?:ProjectLinkController;onDrawing?:(source:DrawingLinkSource)=>void;onCrossSource?:(nav:CrossRowNavigation)=>void}){
 const [open,setOpen]=useState(false),[navigationIssue,setNavigationIssue]=useState("");
 const navigate=(source:ProjectLinkSource,proof:CrossRowNavigation["proof"])=>{setNavigationIssue("");if(onCrossSource&&!dirty){const nav=makeCrossRowNavigation(row,revision,documentKey,source,proof);if(nav){onCrossSource(nav);return;}setNavigationIssue("Nie potwierdzono dokładnej rewizji lub odwołania. Sprawdź źródło.");return;}if(source.kind==="stored_excerpt")onDocument?.(source.documentId);else onDrawing?.(source);};
 const drawings=useMemo(()=>open&&!dirty?reverseDrawingEvidence(pages,row,revision,documentKey):[],[open,dirty,pages,row,revision,documentKey]);
 const approved=open&&!dirty?currentProjectLinks(projectMap?.list??null,revision,documentKey).filter(l=>sameLinkRow(l.link.row,row)):[];
 const passages=useMemo(()=>open?findProjectPassages(row,documents.passages):[],[open,row,documents]);
 return <details className={s.reverseDetails} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Projekt i rzuty</summary>{open&&<div className={s.card}>
  {navigationIssue&&<p role="alert">{navigationIssue}</p>}<small>Fragmenty są kandydatami na podstawie zapisanych wyciągów i lokalnie otwartych stron. Brak wyniku nie dowodzi braku robót. Nic nie zmienia kosztorysu.</small>
  {projectMap&&<><h4>✓ Trwałe powiązania</h4><ProjectLinkStatus map={projectMap}/>
  {dirty?<p>Zapisz lub odrzuć zmiany, aby sprawdzić trwałe relacje.</p>:approved.length===0?<p>Nie zapisano zatwierdzonych relacji tej pozycji w aktualnej rewizji.</p>:approved.map(l=>{const src=l.link.source;const image=src.kind!=='stored_excerpt'?pages.find(p=>p.revision===revision&&p.documentKey===documentKey&&p.labels.some(e=>exactDrawingSource(src,p,e.label))):undefined;return <article key={l.id} className={s.matchRow}><span className={s.reviewedBadge}>✓ Zatwierdzone · rew. {l.link.revision}</span><strong>{reviewedSourceName(l)}</strong>{src.kind!=='stored_excerpt'?<><p>{src.label.text}</p>{image?<Crop page={image} label={src.label}/>:<small>Obraz jest lokalny. Otwórz oryginał o identycznym SHA-256, aby zobaczyć wycinek.</small>}<small>SHA-256 {src.sha256} · {drawingLabelCitation(src.label)}</small>{(onDrawing||onCrossSource)&&<button type="button" className={base.button} onClick={()=>navigate(src,"reviewed")}>Otwórz tę stronę PDF</button>}</>:<><blockquote>{src.quote}</blockquote>{(onDocument||onCrossSource)&&<button type="button" className={base.button} onClick={()=>navigate(src,"reviewed")}>Przejdź do zapisanego dokumentu</button>}</>}{projectMap.canWrite&&<button type="button" className={base.button} disabled={projectMap.busy} onClick={()=>projectMap.revoke(l.id)}>Cofnij powiązanie</button>}</article>;})}</>}
  <h4>Rzuty · rewizja {revision||'brak'}</h4>
  {dirty?<p>Powiązania rysunkowe dotyczą zapisanej wyceny. Zapisz lub odrzuć zmiany, aby sprawdzić aktualną rewizję.</p>:!drawings.length?<p>Brak powiązania w tej sesji dla bieżącej rewizji. Otwórz rysunek w Dokumenty → Pomiary 2D.</p>:drawings.filter(({page,label})=>!approved.some(l=>l.link.source.kind!=='stored_excerpt'&&exactDrawingSource(l.link.source,page,label))).map(({page,label,match})=><article className={s.matchRow} key={page.sha256+':'+page.page+':'+drawingLabelKey(label)}><strong>{label.text}</strong><Crop page={page} label={label}/><small>{page.name} · strona {page.page}/{page.total} · SHA-256 {page.sha256}</small><small>{match.why} · {drawingLabelCitation(label)}</small>{onCrossSource&&!dirty&&<button type="button" className={base.button} onClick={()=>navigate(drawingLinkSource(page,label),"candidate")}>Otwórz tę stronę PDF · kandydat</button>}</article>)}
  <h4>Zapisane fragmenty dokumentacji</h4><small>{documents.coverage.representedDocuments}/{documents.coverage.currentRecords} aktualnych wyciągów · {documents.coverage.selectedPassages} fragmentów. {documents.coverage.passageLimitReached||documents.coverage.truncated?'Zakres częściowy.':''}</small>
  {!passages.length?<p>Brak wystarczającego dopasowania w dostępnej treści.</p>:passages.map(({passage:p,why})=><article className={s.matchRow} key={p.id}><strong>{p.title} · {p.version===null?'wersja nieustalona':'v'+p.version}</strong><blockquote>{p.quote}</blockquote><small>{p.pageLabel===undefined?'Strona nieustalona':'Strona '+p.pageLabel+' wg wyciągu'} · znak {p.offset+1} · {why}</small><div className={base.actions}>{(onDocument||onCrossSource&&!dirty)&&<button type="button" className={base.button} onClick={()=>navigate(excerptLinkSource(p),"candidate")}>Przejdź do zapisanego dokumentu</button>}{projectMap&&!dirty&&<ProjectLinkApproval map={projectMap} row={row} source={excerptLinkSource(p)} revision={revision} documentKey={documentKey} approved={approvedForSource(projectMap,revision,documentKey,row,excerptLinkSource(p))}/>} {p.sourceUrl&&<a href={p.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz źródło ↗</a>}</div></article>)}
  {!dirty&&revision>0&&!!documentKey&&!documentKey.startsWith("unknown:")&&<TenderProjectAiEvidence key={`${revision}:${documentKey}:${JSON.stringify([row.id,row.label,row.unit,row.quantity,row.reference])}`} row={row} documents={documents} onSource={p=>navigate(excerptLinkSource(p),"candidate")}/>}
 </div>}</details>;
}
