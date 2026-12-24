"use client";
import {useState,useRef,useEffect} from "react";
import type {PurchaseEvidence} from "@/lib/tenders/purchase-evidence";
import type {EstimateRow} from "@/lib/tenders/estimates";
import {describeMaterialPurchaseBasis,materialPurchaseBasisMatches,selectMaterialPurchaseBasis,type MaterialPurchaseBasis} from "@/lib/tenders/material-purchase-basis";
import s from "./TenderEstimate.module.css";
import base from "./TenderLoop.module.css";
const format=(v:number)=>v.toLocaleString("pl-PL",{maximumFractionDigits:6});
type Props={workspaceId:string;tenderId:string;row:EstimateRow;onApply:(basis:MaterialPurchaseBasis)=>void;onRemove:()=>void};
export default function TenderPurchaseEvidence({workspaceId,tenderId,row,onApply,onRemove}:Props){
 const {label,unit}=row;
 const [rows,setRows]=useState<PurchaseEvidence[]|null>(null),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [selected,setSelected]=useState<number|null>(null),[delivery,setDelivery]=useState<""|"included"|"excluded">(""),[note,setNote]=useState(""),[review,setReview]=useState("");
 const request=useRef<AbortController|null>(null);useEffect(()=>()=>request.current?.abort(),[]);
 const scope={...row,label:label.trim(),unit:unit.trim()};
 const applied=row.material_purchase_basis,stale=!!applied&&!materialPurchaseBasisMatches(applied,scope);
 const reviewKey=JSON.stringify([selected,scope.label,scope.unit,scope.quantity,scope.material,scope.transport,delivery,note]);
 const chosen=selected!==null?rows?.[selected]:undefined;
 const candidate=chosen?selectMaterialPurchaseBasis(chosen,scope,delivery,note,review===reviewKey):null;
 async function search(){const c=new AbortController();request.current?.abort();request.current=c;setBusy(true);setError("");setRows(null);setSelected(null);setReview("");setDelivery("");setNote("");try{
 const q=new URLSearchParams({workspaceId,tenderId,label:label.trim(),unit:unit.trim()});const res=await fetch("/api/company/tenders/purchase-evidence?"+q,{signal:c.signal,cache:"no-store"});const data=await res.json();if(!res.ok||!Array.isArray(data.samples))throw new Error(data.error||"Błąd odczytu.");if(!c.signal.aborted){setRows(data.samples.slice(0,20));setReason(data.reason);}
 }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");}finally{if(!c.signal.aborted)setBusy(false);}}
 return <details className={s.editor} open={stale||undefined}><summary>Dowody zakupu z własnych faktur {applied?(stale?"· wymaga ponownego sprawdzenia":"· przypisano cenę"):""}</summary>
 <p className={base.muted}>Dokładny opis i jednostka karty materiału oraz pozycji faktury, maksymalnie 20 zapisów. Cena historyczna nie gwarantuje dzisiejszej dostępności ani ceny przy innej ilości. Bez przeliczeń walut lub jednostek.</p>
 {applied&&<div className={s.scopeCheck}><p>{describeMaterialPurchaseBasis(applied)}</p>{stale&&<p role="alert" className={base.alert}>Zmienił się opis, jednostka, obmiar, materiał lub transport. Potwierdź ponownie cenę i sposób dostawy albo odłącz dowód.</p>}<button type="button" className={base.button} onClick={()=>{onRemove();setReview("");}}>Odłącz podstawę ceny (zweryfikuj ręcznie)</button></div>}
 <button type="button" className={base.button} disabled={busy||label.trim().length<3||!unit.trim()} onClick={search}>{busy?"Sprawdzam…":"Sprawdź zakupy"}</button>
 {error&&<p role="alert">{error}</p>}{rows?.length===0&&<p>{reason==="ambiguous"?"Niejednoznaczna karta materiału.": "Nie znaleziono zgodnego dowodu zakupu."}</p>}{rows?.map((r,i)=><article key={String(r.id)+":"+i} className={s.scopeCheck}><b>{format(r.unitPriceNet)} {r.currency} netto/{r.unit}</b><p>{String(r.material)} · ilość {r.quantity} {r.unit} · {String(r.date)} · faktura {String(r.invoiceNumber)}, poz. {String(r.lineNumber)}</p>{r.currency==="PLN"?<button type="button" className={base.button} aria-pressed={selected===i} onClick={()=>{setSelected(i);setDelivery("");setNote("");setReview("");}}>Rozważ tę cenę materiału</button>:<small>Waluta inna niż PLN: tylko podgląd.</small>}</article>)}
 {chosen&&<section aria-label="Weryfikacja historycznej ceny materiału" className={s.scopeCheck}><h3>Wstaw tylko cenę materiału</h3><p>Obecna cena {format(row.material)} → {format(chosen.unitPriceNet)} zł netto/{unit}. Obmiar {format(row.quantity)} {unit}, pozostała robocizna, sprzęt, transport ({format(row.transport)} zł/j.m.), odbiór i inne koszty pozostaną bez zmian.</p>
 <label className={base.field}>Dostawa w historycznej cenie<select value={delivery} onChange={e=>{setDelivery(e.target.value as typeof delivery);setReview("");}}><option value="">Nieustalona – nie można zastosować</option><option value="included">Dostawa ujęta w cenie materiału</option><option value="excluded">Dostawa poza ceną materiału</option></select></label>
 <label className={base.field}>Rozliczenie dostawy w tym kosztorysie (bez danych faktury)<textarea maxLength={300} value={note} onChange={e=>{setNote(e.target.value);setReview("");}} placeholder="np. dostawa już w cenie, osobny transport dotyczy tylko urobku"/></label>
 <p className={base.notice}>Sprawdź, czy dostawa nie jest już w materiale, transporcie albo innej pozycji. Do kosztorysu dostępnego innym kosztorysantom przeniesiesz tylko cenę, datę, nazwę, jednostkę i własne rozstrzygnięcie; bez numeru faktury, dostawcy i ilości historycznego zakupu.</p>
 <label className={s.confirmCosts}><input type="checkbox" checked={review===reviewKey} onChange={e=>setReview(e.target.checked?reviewKey:"")}/> Potwierdzam zgodność materiału, jednostki i aktualnego obmiaru, cenę historyczną oraz brak podwójnej dostawy.</label>
 <button type="button" className={base.primary} disabled={!candidate} onClick={()=>{if(candidate){onApply(candidate);setSelected(null);setReview("");}}}>Wstaw cenę materiału do pozycji</button> <button type="button" className={base.button} onClick={()=>{setSelected(null);setReview("");}}>Anuluj</button>
 <p className={base.muted}>To tylko stawka robocza, nie potwierdzenie wszystkich kosztów. Dokończ weryfikację pozycji przed zapisem.</p></section>}
 </details>;
}
