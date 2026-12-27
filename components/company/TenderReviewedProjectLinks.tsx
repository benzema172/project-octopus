"use client";
import {useState} from 'react';
import {currentProjectLinks,exactDrawingSource,readProjectLinkSource,sameLinkRow,type DrawingLinkSource,type ProjectLinkSource,type StoredProjectLink,type ProjectLinkList} from '@/lib/tenders/reviewed-project-links';
import {drawingLabelCitation,OCR_MIN_REVIEW_CONFIDENCE} from '@/lib/tenders/drawing-ocr-layout';
import type {DrawingCostRow,DrawingPageEvidence,DrawingLabel,DrawingMatch} from '@/lib/tenders/drawing-estimate-links';
import type {ProjectLinkController} from './useReviewedProjectLinks';
import {makeCrossRowNavigation,type CrossRowNavigation} from '../../lib/tenders/project-navigation';
import base from './TenderLoop.module.css';
import s from './TenderPdfTakeoff.module.css';
export const formatLinkDate=(v:string)=>new Date(v).toLocaleString('pl-PL',{timeZone:'Europe/Warsaw'});
export function reviewedSourceName(link:StoredProjectLink){
 const src=link.link.source;
 return src.kind!=='stored_excerpt'?src.name+' · strona '+src.page+'/'+src.total:src.title+' · '+(src.pageLabel===null?'strona nieustalona':'strona '+src.pageLabel)+' · znak '+(src.offset+1);
}
export function ProjectLinkStatus({map}:{map:ProjectLinkController}){
 return <>{map.loading&&<p role="status">Wczytuję trwałą mapę projektu…</p>}{map.error&&<p role="alert">{map.error}</p>}{map.notice&&<p role="status">{map.notice}</p>}{map.list&&(map.list.partial||map.list.invalid>0)&&<p role="alert">Mapa niepełna lub niespójna. Nie potwierdzamy aktualności i blokujemy zapis.</p>}</>;
}
export function ProjectLinkApproval({map,row,source,revision,documentKey,approved}:{map:ProjectLinkController;row:DrawingCostRow;source:ProjectLinkSource;revision:number;documentKey:string;approved?:StoredProjectLink}){
 if(approved)return <span className={s.reviewedBadge}>✓ Zatwierdzone · rew. {approved.link.revision}</span>;
 if(!map.canWrite)return null;
 if(source.kind==='pdf_ocr'&&(source.label.ocr?.confidence??0)<OCR_MIN_REVIEW_CONFIDENCE)return <small>Za niska pewność OCR (poniżej 60%). Sprawdź ręcznie lub popraw orientację obrazu.</small>;
 return <button type="button" className={base.button} disabled={map.busy||!map.list?.writable||map.list.revision!==revision||map.list.documentKey!==documentKey} onClick={()=>map.review(row,source,revision)}>Zatwierdź powiązanie</button>;
}
// Enrich the locally extracted label only after exact file/page/coordinates/row match.
export function reviewedDrawingMatches(list:ProjectLinkList|null,revision:number,documentKey:string,page:Pick<DrawingPageEvidence,'sha256'|'page'|'total'|'geometry'>,label:DrawingLabel,rows:DrawingCostRow[],candidates:DrawingMatch[]){
 const byId=new Map(candidates.map(m=>[m.row.id,m]));
 for(const l of currentProjectLinks(list,revision,documentKey)){
  if(l.link.source.kind==='stored_excerpt'||!exactDrawingSource(l.link.source,page,label))continue;
  const row=rows.find(r=>r.id===l.link.row.id);if(!row||!sameLinkRow(l.link.row,row))continue;
  byId.set(row.id,{row,kind:'user_reviewed',why:'Ręcznie zatwierdzone powiązanie tego źródła i rewizji, nie suma zakresu.'});
 }
 return [...byId.values()].sort((a,b)=>Number(b.kind==='user_reviewed')-Number(a.kind==='user_reviewed')).slice(0,12);
}
export function approvedForSource(map:ProjectLinkController,revision:number,documentKey:string,row:DrawingCostRow,source:ProjectLinkSource){
 return currentProjectLinks(map.list,revision,documentKey).find(l=>sameLinkRow(l.link.row,row)&&(l.link.source.kind!=='stored_excerpt'&&source.kind!=='stored_excerpt'?exactDrawingSource(l.link.source,source,source.label):JSON.stringify(l.link.source)===JSON.stringify(readProjectLinkSource(source))));
}
export function ReviewedProjectMap({map,revision,documentKey,onDrawing,onRow,onCrossRow,onDocument}:{map:ProjectLinkController;revision:number;documentKey:string;onDrawing:(source:DrawingLinkSource)=>void;onRow:(id:string,variants:string[])=>void;onCrossRow?:(nav:CrossRowNavigation)=>void;onDocument:(id:string)=>void}){
 const [showStale,setShowStale]=useState(false),[limit,setLimit]=useState(20);
 const current=currentProjectLinks(map.list,revision,documentKey),consistent=map.list?.revision===revision&&map.list.documentKey===documentKey&&!map.list.partial&&!map.list.invalid;
 const stale=map.list?.links.filter(l=>!current.some(c=>c.id===l.id))??[],rows=showStale?stale:current;
 return <section className={s.card} aria-label="Trwała mapa powiązań projektu">
  <h3>Trwała mapa projektu ↔ kosztorys</h3><p>Ręcznie zatwierdzone relacje pozostają po zamknięciu karty. Nie przechowujemy obrazów lub PDF na serwerze i nie sumujemy zakresów ani nie zmieniamy cen. Maks. 400 aktywnych relacji / 800 zdarzeń historii.</p>
  <div className={base.actions}><button type="button" className={base.button} onClick={map.refresh} disabled={map.busy}>Odśwież mapę</button><button type="button" className={base.button} aria-pressed={showStale} onClick={()=>{setShowStale(v=>!v);setLimit(20);}}>{showStale?'Aktualne '+current.length:'Poprzednie / do weryfikacji '+stale.length}</button></div>
  <ProjectLinkStatus map={map}/>
  {map.list&&!consistent&&<p className={base.notice}>Mapa nie odpowiada bieżącej wersji dokumentów lub wyceny. Powiązania nie są traktowane jako aktualne.</p>}
  {map.list&&consistent&&!map.list.writable&&<p className={base.notice}>Zapis niedostępny bez wyceny, przy niepełnym zestawie dokumentów lub poza etapem szczegółowym.</p>}
  {map.list&&<p>Aktualne: {current.length} · poprzednie / do weryfikacji: {stale.length}.</p>}
  {map.list&&rows.length===0&&<p>Brak powiązań w tej grupie.</p>}
  {rows.slice(0,limit).map(l=><article key={l.id} className={s.matchRow}><strong>{l.link.row.label}</strong><small>{l.link.row.reference||'Bez odwołania'} · {l.link.row.quantity.toLocaleString('pl-PL')} {l.link.row.unit} · rewizja {l.link.revision} · {formatLinkDate(l.createdAt)}</small>
   <span>{reviewedSourceName(l)}</span><small>{l.link.source.kind!=='stored_excerpt'?l.link.source.label.text:l.link.source.quote}</small>
   {l.link.source.kind!=='stored_excerpt'&&<small>SHA-256 {l.link.source.sha256} · {drawingLabelCitation(l.link.source.label)} · deklaracja użytkownika, oryginał musi zgadzać się po SHA.</small>}
   {showStale?<small>Wymaga ponownego potwierdzenia po zmianie dokumentu albo wyceny.</small>:<span className={s.reviewedBadge}>✓ Zatwierdzone dla zapisanej wersji</span>}
   <div className={base.actions}>{!showStale&&<button type="button" className={base.button} onClick={()=>{const nav=makeCrossRowNavigation({...l.link.row,unitCost:null,lineCost:null},revision,documentKey,l.link.source,"reviewed");if(nav&&onCrossRow)onCrossRow(nav);else onRow(l.link.row.id,l.link.row.variants);}}>Przejdź do kosztorysu</button>}{!showStale&&(l.link.source.kind!=='stored_excerpt'?<button className={base.button} type="button" onClick={()=>onDrawing(l.link.source as DrawingLinkSource)}>Otwórz tę stronę PDF</button>:<button className={base.button} type="button" onClick={()=>onDocument((l.link.source as {documentId:string}).documentId)}>Przejdź do dokumentu</button>)}{map.canWrite&&<button type="button" className={base.button} disabled={map.busy||!!map.list?.partial||!!map.list?.invalid} onClick={()=>map.revoke(l.id)}>Cofnij</button>}</div>
  </article>)}{rows.length>limit&&<button type="button" className={base.button} onClick={()=>setLimit(n=>n+20)}>Pokaż kolejne {Math.min(20,rows.length-limit)} · {limit}/{rows.length}</button>}
 </section>;
}
export function ReviewedDocumentRows({documentId,map,revision,documentKey,onRow,onCrossRow}:{documentId:string;map:ProjectLinkController;revision:number;documentKey:string;onRow:(id:string,variants:string[])=>void;onCrossRow?:(nav:CrossRowNavigation)=>void}){
 const links=currentProjectLinks(map.list,revision,documentKey).filter(l=>l.link.source.kind==='stored_excerpt'&&l.link.source.documentId===documentId);
 if(!links.length)return null;
 return <details className={s.card}><summary>✓ Zatwierdzone powiązania z kosztorysem ({links.length})</summary>{links.map(l=><article key={l.id} className={s.matchRow}><strong>{l.link.row.label}</strong><small>{l.link.row.quantity} {l.link.row.unit} · {l.link.row.reference||'Bez odwołania'}</small><blockquote>{(l.link.source as {quote:string}).quote}</blockquote><button className={base.button} type="button" onClick={()=>{const nav=makeCrossRowNavigation({...l.link.row,unitCost:null,lineCost:null},revision,documentKey,l.link.source,"reviewed");if(nav&&onCrossRow)onCrossRow(nav);else onRow(l.link.row.id,l.link.row.variants);}}>Przejdź do kosztorysu</button></article>)}</details>;
}
export type {RowNavigation} from "../../lib/tenders/project-navigation";
