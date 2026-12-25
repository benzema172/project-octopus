"use client";
import {useEffect,useMemo,useRef,useState} from 'react';
import {findProjectPassages,reverseDrawingEvidence,type DrawingPageEvidence,type DrawingCostRow,type DrawingLabel} from '@/lib/tenders/drawing-estimate-links';
import type {LocalDocumentSelection} from '@/lib/tenders/local-document-semantic';
import s from './TenderPdfTakeoff.module.css';
import base from './TenderLoop.module.css';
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
export default function TenderEstimateProjectPeek({row,revision,pages,documentKey,documents,dirty,onDocument}:{row:DrawingCostRow;revision:number;pages:DrawingPageEvidence[];documentKey:string;documents:LocalDocumentSelection;dirty:boolean;onDocument?:(id:string)=>void}){
 const [open,setOpen]=useState(false);
 const drawings=useMemo(()=>open&&!dirty?reverseDrawingEvidence(pages,row,revision,documentKey):[],[open,dirty,pages,row,revision,documentKey]);
 const passages=useMemo(()=>open?findProjectPassages(row,documents.passages):[],[open,row,documents]);
 return <details className={s.reverseDetails} onToggle={e=>setOpen(e.currentTarget.open)}><summary>Projekt i rzuty</summary>{open&&<div className={s.card}>
  <small>Fragmenty są kandydatami na podstawie zapisanych wyciągów i lokalnie otwartych stron. Brak wyniku nie dowodzi braku robót. Nic nie zmienia kosztorysu.</small>
  <h4>Rzuty · rewizja {revision||'brak'}</h4>
  {dirty?<p>Powiązania rysunkowe dotyczą zapisanej wyceny. Zapisz lub odrzuć zmiany, aby sprawdzić aktualną rewizję.</p>:!drawings.length?<p>Brak powiązania w tej sesji dla bieżącej rewizji. Otwórz rysunek w Dokumenty → Pomiary 2D.</p>:drawings.map(({page,label,match})=><article className={s.matchRow} key={page.sha256+':'+page.page+':'+label.start}><strong>{label.text}</strong><Crop page={page} label={label}/><small>{page.name} · strona {page.page}/{page.total} · SHA-256 {page.sha256}</small><small>{match.why} · znaki {label.start}–{label.end}</small></article>)}
  <h4>Zapisane fragmenty dokumentacji</h4><small>{documents.coverage.representedDocuments}/{documents.coverage.currentRecords} aktualnych wyciągów · {documents.coverage.selectedPassages} fragmentów. {documents.coverage.passageLimitReached||documents.coverage.truncated?'Zakres częściowy.':''}</small>
  {!passages.length?<p>Brak wystarczającego dopasowania w dostępnej treści.</p>:passages.map(({passage:p,why})=><article className={s.matchRow} key={p.id}><strong>{p.title} · {p.version===null?'wersja nieustalona':'v'+p.version}</strong><blockquote>{p.quote}</blockquote><small>{p.pageLabel===undefined?'Strona nieustalona':'Strona '+p.pageLabel+' wg wyciągu'} · znak {p.offset+1} · {why}</small><div className={base.actions}>{onDocument&&<button type="button" className={base.button} onClick={()=>onDocument(p.documentId)}>Przejdź do zapisanego dokumentu</button>}{p.sourceUrl&&<a href={p.sourceUrl} target="_blank" rel="noopener noreferrer">Otwórz źródło ↗</a>}</div></article>)}
 </div>}</details>;
}
