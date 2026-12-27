"use client";
import {useEffect,useId,useRef,useState} from 'react';
import {usePreviewInteraction} from './usePreviewInteraction';
import {createPortal} from 'react-dom';
import {canCompareQuantity,type DrawingLabel,type DrawingMatch,type DrawingCostRow} from '@/lib/tenders/drawing-estimate-links';
import {drawingLabelCitation,OCR_MIN_REVIEW_CONFIDENCE} from '@/lib/tenders/drawing-ocr-layout';
import type {TakeoffRow} from '@/lib/tenders/pdf-takeoff';
import s from './TenderPdfTakeoff.module.css';
import base from './TenderLoop.module.css';
const money=new Intl.NumberFormat('pl-PL',{style:'currency',currency:'PLN'});
const number=(n:number)=>n.toLocaleString('pl-PL',{maximumFractionDigits:4});
const origin={boq:'Przedmiar',design:'Projekt',added:'Uzupełnienie'};
const kinds={user_reviewed:'✓ Zatwierdzone',exact_text:'Zgodny opis',material_context:'Materiał + kontekst',material_uncertain:'Niejednoznaczne',symbol_reference:'Oznaczenie w odwołaniu',related_layer:'Możliwa warstwa powiązana'};

export function DrawingMatchRows({matches,revision,compact=false,onOpenRow}:{matches:DrawingMatch[];revision:number;compact?:boolean;onOpenRow?:(match:DrawingMatch)=>void}){
 return <><small>Rewizja kosztorysu: {revision||'brak'} · do 12 kandydatów, nie automatyczne przypisanie.</small>
 {!matches.length?<p>Nie znaleziono wystarczającego dopasowania w zapisanej wycenie. Sprawdź legendę lub doprecyzuj opis.</p>:matches.slice(0,compact?4:12).map(m=><article key={m.row.id} className={s.matchRow}>
  <strong>{m.row.label}</strong><small className={s.matchBadge} data-kind={m.kind}>{kinds[m.kind]} · {origin[m.row.origin]}</small>
  <span>{number(m.row.quantity)} {m.row.unit} · {m.row.unitCost===null?'Cena niepotwierdzona':money.format(m.row.unitCost)+' / '+m.row.unit}{m.row.lineCost!==null?' · '+money.format(m.row.lineCost)+' netto':''}</span>
  <small>{m.row.reference||'Bez odwołania'}{m.row.documentRevision?' · '+m.row.documentRevision:''} · {m.row.variants.map(v=>v==='boq'?'przedmiar':v==='design'?'projekt':'FULL').join(', ')||'brak wariantu'}</small><small>{m.why}</small>{revision>0&&onOpenRow&&<button type="button" className={base.button} aria-label={"Otwórz pozycję kosztorysu: "+m.row.label} onClick={e=>{e.stopPropagation();onOpenRow(m);}}>Otwórz pozycję ↗</button>}
 </article>)}{compact&&matches.length>4&&<small>Jeszcze {matches.length-4} kandydatów w panelu poniżej.</small>}</>;
}
export type LabelWithMatches={label:DrawingLabel;matches:DrawingMatch[]};
// SVG interaction is isolated from measurement clicks. No network request on hover.
export function DrawingHotspot({entry,revision,pinned,otherPinned,onSelect,onClose,onOpenRow}:{entry:LabelWithMatches;revision:number;pinned:boolean;otherPinned:boolean;onSelect:()=>void;onClose:()=>void;onOpenRow?:(match:DrawingMatch)=>void}){
 const ref=useRef<SVGRectElement>(null),[pos,setPos]=useState<{left:number;top?:number;bottom?:number;width:number;maxHeight:number}|null>(null);
 const popupId=useId();
 const {open,setPanel,setTrigger,focusPanel,enter,leave,focus,blur,dismiss}=usePreviewInteraction({pinned,onDismiss:onClose,enabled:!otherPinned});
 useEffect(()=>{
  if(!open)return;
  function place(){const a=ref.current?.getBoundingClientRect();if(!a)return;const w=Math.min(440,window.innerWidth-16),below=window.innerHeight-a.bottom-12,above=a.top-12;
   setPos({left:Math.max(8,Math.min(a.left,window.innerWidth-w-8)),...(below>=240||below>=above?{top:a.bottom+5,maxHeight:Math.max(60,below)}:{bottom:window.innerHeight-a.top+5,maxHeight:Math.max(60,above)}),width:w});}
  place();window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
  return()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);};
 },[open]);
 const l=entry.label;
 const select=(keyboard=false)=>{if(pinned)dismiss(false);else{onSelect();if(keyboard)focusPanel();}};
 return <><rect ref={node=>{ref.current=node;setTrigger(node);}} x={l.x} y={l.y} width={l.w} height={l.h} className={s.hotspot+" "+(entry.matches.some(m=>m.kind==="user_reviewed")?s.reviewedHotspot:l.ocr?s.ocrHotspot:"")} tabIndex={0} role="button" aria-label={'Powiązania kosztorysowe: '+l.text} aria-expanded={open} aria-controls={open?popupId:undefined} onPointerEnter={enter} onPointerLeave={leave} onFocus={focus} onBlur={blur} onClick={e=>{e.stopPropagation();select();}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(true);}}}>
  <title>{l.text}</title>
 </rect>{open&&pos&&createPortal(<section id={popupId} ref={setPanel} tabIndex={0} onPointerEnter={enter} onPointerLeave={leave} onFocus={focus} onBlur={blur} className={s.drawingPopover} style={pos} role="region" aria-label="Powiązania oznaczenia z kosztorysem">
  <header><strong>{l.text}</strong><button type="button" className={base.button} aria-label="Zamknij podgląd oznaczenia" onClick={()=>dismiss(true)}>×</button></header>
  {l.ocr&&<small>{drawingLabelCitation(l)}. {l.ocr.confidence<OCR_MIN_REVIEW_CONFIDENCE?"Niska pewność: nie zatwierdzamy tego odczytu.":"Zweryfikuj odczyt z rysunkiem."}</small>}
  <DrawingMatchRows matches={entry.matches} revision={revision} compact onOpenRow={onOpenRow}/>
 </section>,document.body)}</>;
}
export type ConfirmedDrawingComparison={revision:number;measurementId:number;measurementLabel:string;measurementValue:number;unit:string;row:DrawingCostRow;delta:number;scope:'user_confirmed_whole_row'};
export function drawingComparison(measurement:TakeoffRow,row:DrawingCostRow,revision:number,confirmed:boolean):ConfirmedDrawingComparison|null{
 const value=measurement.correction?.value??measurement.calculated;
 if(!revision||!canCompareQuantity(row,measurement.unit,value,confirmed))return null;
 return {revision,measurementId:measurement.id,measurementLabel:measurement.label,measurementValue:value,unit:measurement.unit,row,delta:value-row.quantity,scope:'user_confirmed_whole_row'};
}
export function DrawingMeasurementLinks({measurement,matches,revision,selection,onSelection,onOpenRow}:{measurement:TakeoffRow;matches:DrawingMatch[];revision:number;selection:{rowId:string;confirmed:boolean}|undefined;onSelection:(x:{rowId:string;confirmed:boolean})=>void;onOpenRow?:(match:DrawingMatch)=>void}){
 const chosen=matches.find(m=>m.row.id===selection?.rowId),comparison=chosen?drawingComparison(measurement,chosen.row,revision,selection?.confirmed===true):null;
 return <details className={s.card}><summary>Porównaj z kosztorysem · {matches.length} kandydatów</summary><DrawingMatchRows matches={matches} revision={revision} onOpenRow={onOpenRow}/>
 {matches.length>0&&<><label className={base.field}>Wybierz pozycję do ręcznego porównania<select aria-label={'Pozycja do porównania pomiaru '+measurement.id} value={chosen?.row.id??''} onChange={e=>onSelection({rowId:e.target.value,confirmed:false})}><option value="">Wybierz pozycję</option>{matches.map(m=><option key={m.row.id} value={m.row.id}>{m.row.label} · {m.row.quantity} {m.row.unit}</option>)}</select></label>
 {chosen&&<><p>Pomiar: {number(measurement.correction?.value??measurement.calculated)} {measurement.unit} · cała pozycja: {number(chosen.row.quantity)} {chosen.row.unit}.</p>
 <label className={base.check}><input type="checkbox" checked={selection?.confirmed===true} onChange={e=>onSelection({rowId:chosen.row.id,confirmed:e.target.checked})}/> Potwierdzam, że pomiar i pozycja obejmują identyczny, cały zakres, nie tylko fragment.</label>
 {comparison?<p role="status"><strong>Różnica ilości (pomiar − kosztorys): {comparison.delta>0?'+':''}{number(comparison.delta)} {comparison.unit}</strong>. To porównanie ręczne, bez zmiany kosztorysu.</p>:<small>Bez potwierdzenia pełnego zakresu nie liczymy różnicy.</small>}</>}
 </>}
 </details>;
}
