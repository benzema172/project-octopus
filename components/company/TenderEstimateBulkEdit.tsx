"use client";
import {useMemo,useState} from "react";
import {ESTIMATE_VARIANTS,type EstimateInput,type EstimateRow,type EstimateVariant} from "../../lib/tenders/estimates";
import {BULK_FIELDS,BULK_FIELD_LABELS,bulkEstimateBlock,previewBulkEstimateEdit,type BulkField,type BulkOperation} from "../../lib/tenders/bulk-estimate-edit";
import TenderRenderPager from "./TenderRenderPager";
import {ESTIMATE_PAGE_SIZE,renderPage} from "@/lib/tenders/render-window";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import c from "./TenderEstimateBulkEdit.module.css";
const NAMES={boq:"Przedmiar",design:"Projekt",full:"Pełny zakres"} as const;
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
type Successful=Extract<ReturnType<typeof previewBulkEstimateEdit>,{ok:true}>;
type Preview={base:EstimateInput;variant:EstimateVariant;selection:string;operation:BulkOperation;result:Successful};
type Props={draft:EstimateInput;variant:EstimateVariant;rows:readonly EstimateRow[];selected:readonly string[];onSelect:(ids:string[])=>void;onApply:(base:EstimateInput,next:EstimateInput)=>boolean;onClose:()=>void;disabled:boolean};
const keyOf=(ids:readonly string[])=>JSON.stringify([...ids].sort());
const numeric=(v:number)=>v.toLocaleString("pl-PL",{maximumFractionDigits:6});
export default function TenderEstimateBulkEdit({draft,variant,rows,selected,onSelect,onApply,onClose,disabled}:Props){
 const [field,setField]=useState<BulkField>("material"),[mode,setMode]=useState<BulkOperation["mode"]>("percent"),[value,setValue]=useState(""),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(""),[blocked,setBlocked]=useState<{id:string;label:string;why:string}[]>([]),[allChanges,setAllChanges]=useState(false),[previewPage,setPreviewPage]=useState(0);
 const eligible=useMemo(()=>rows.filter(row=>!bulkEstimateBlock(row)).map(row=>row.id),[rows]),selection=keyOf(selected);
 const validPreview=preview!==null&&preview.base===draft&&preview.variant===variant&&preview.selection===selection&&preview.operation.field===field&&preview.operation.mode===mode&&value.trim()!==""&&preview.operation.value===Number(value);
 const previewWindow=useMemo(()=>renderPage(preview?.result.changes??[],previewPage,ESTIMATE_PAGE_SIZE),[preview?.result.changes,previewPage]);
 function clearPreview(){setPreviewPage(0);setPreview(null);setError("");setBlocked([]);setAllChanges(false);}
 function calculate(){clearPreview();if(!value.trim()){setError("Wpisz wartość zmiany.");return;}const op={field,mode,value:Number(value)};const result=previewBulkEstimateEdit(draft,variant,selected,op);if(!result.ok){setError(result.reason);setBlocked(result.blocked??[]);return;}setPreview({base:draft,variant,selection,operation:op,result});}
 return <section className={s.editor+" "+c.panel} aria-label="Edycja zbiorcza kosztorysu">
  <header className={c.header}><div><strong>Edycja zbiorcza · {selected.length} zaznaczonych</strong><small>Wariant: {NAMES[variant]} · {rows.length-eligible.length} wymagających edycji indywidualnej.</small></div><button type="button" className={base.button} onClick={onClose}>Zamknij</button></header>
  <div className={base.actions}><button type="button" className={base.button} disabled={disabled||!eligible.length} onClick={()=>{onSelect(eligible);clearPreview();}}>Zaznacz kwalifikujące się w całym wariancie ({eligible.length})</button><button type="button" className={base.button} disabled={disabled||!selected.length} onClick={()=>{onSelect([]);clearPreview();}}>Wyczyść zaznaczenie</button></div>
  <div className={c.fields}>
   <label className={base.field}>Pole<select value={field} disabled={disabled} onChange={e=>{setField(e.target.value as BulkField);clearPreview();}}>{BULK_FIELDS.map(k=><option key={k} value={k}>{BULK_FIELD_LABELS[k]}</option>)}</select></label>
   <label className={base.field}>Operacja<select value={mode} disabled={disabled} onChange={e=>{setMode(e.target.value as BulkOperation["mode"]);clearPreview();}}><option value="percent">Zmiana o %</option><option value="set">Ustaw wartość</option></select></label>
   <label className={base.field}>{mode==="percent"?"Zmiana (%)":"Nowa wartość"}<input type="number" step="any" min={mode==="percent"?-100:0} max={mode==="percent"?500:1e9} value={value} disabled={disabled} onChange={e=>{setValue(e.target.value);clearPreview();}}/></label>
  </div>
  <small>Pozycje wspólne aktualizują się we wszystkich przypisanych wariantach. Brak ceny pozostaje brakiem ceny. {field==="quantity"?"Zmiana ilości to ręczna korekta obmiaru, a nie zmiana dokumentu źródłowego.":null}</small>
  <div className={base.actions}><button type="button" className={base.button} disabled={disabled||!selected.length} onClick={calculate}>Oblicz podgląd zmian</button></div>
  {error&&<p role="alert" className={base.alert}>{error}</p>}
  {blocked.length>0&&<ul className={c.changes}>{blocked.slice(0,12).map(row=><li key={row.id}><strong>{row.label}</strong><small>{row.why}</small></li>)}{blocked.length>12&&<li>+{blocked.length-12} pozostałych blokad</li>}</ul>}
  {preview&&!validPreview&&<p role="status" className={base.notice}>Podgląd jest nieaktualny. Oblicz go ponownie przed zastosowaniem zmian.</p>}
  {validPreview&&preview&&<div className={c.preview} aria-label="Podgląd skutków edycji zbiorczej">
   <strong>{preview.result.changes.length} pozycji do zmiany · koszt bezpośredni netto</strong>{selected.length>preview.result.changes.length&&<small>Bez zmiany wartości: {selected.length-preview.result.changes.length} zaznaczonych pozycji.</small>}
   <ul className={c.summary}>{ESTIMATE_VARIANTS.map(k=>{const a=preview.result.before.variants[k],b=preview.result.after.variants[k],delta=(Math.round(b.pricedSubtotal*100)-Math.round(a.pricedSubtotal*100))/100;return <li key={k}><strong>{NAMES[k]}</strong><span>{money.format(a.pricedSubtotal)} → {money.format(b.pricedSubtotal)}</span><b data-delta={delta>0?"up":delta<0?"down":"same"}>{delta>0?"+":""}{money.format(delta)}</b>{a.directCost===null||b.directCost===null?<small>Wyłącznie wycenione pozycje · bez ceny {a.pendingRows.length} → {b.pendingRows.length}</small>:null}</li>})}</ul>
   {preview.result.resetScope&&<p className={base.notice}>Po zastosowaniu sprawdź ponownie kontrolę zakresu FULL (dotychczasowe rozstrzygnięcia zostaną wyzerowane).</p>}
   {allChanges&&<TenderRenderPager label="Strony podglądu edycji zbiorczej" {...previewWindow} size={ESTIMATE_PAGE_SIZE} onPage={setPreviewPage}/>}<ul className={c.changes}>{(allChanges?previewWindow.items:preview.result.changes.slice(0,12)).map(row=><li key={row.id}><strong>{row.label}</strong><span>{numeric(row.before)} → {numeric(row.after)}</span><small>{row.variants.map(k=>NAMES[k as EstimateVariant]??k).join(" · ")}</small></li>)}</ul>
   {preview.result.changes.length>12&&<button type="button" className={base.button} onClick={()=>setAllChanges(x=>!x)}>{allChanges?"Zwiń listę":"Pokaż pozostałe "+(preview.result.changes.length-12)+" pozycji"}</button>}
   <small>To jeszcze nie jest zapis do systemu. Zmiany trafią wyłącznie do wersji roboczej; zapisz kosztorys oddzielnie.</small>
   <button type="button" className={base.primary} disabled={disabled} onClick={()=>{if(!validPreview||!onApply(preview.base,preview.result.next))setError("Nie można zastosować nieaktualnego podglądu.");}}>Zastosuj zmiany do wersji roboczej</button>
  </div>}
 </section>;
}
