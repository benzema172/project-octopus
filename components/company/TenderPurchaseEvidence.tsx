"use client";
import {useState,useRef,useEffect} from "react";
import type {PurchaseEvidence} from "@/lib/tenders/purchase-evidence";
import s from "./TenderEstimate.module.css";
import base from "./TenderLoop.module.css";
export default function TenderPurchaseEvidence({workspaceId,tenderId,label,unit}:{workspaceId:string;tenderId:string;label:string;unit:string}){
 const [rows,setRows]=useState<PurchaseEvidence[]|null>(null),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const request=useRef<AbortController|null>(null);useEffect(()=>()=>request.current?.abort(),[]);
 async function search(){const c=new AbortController();request.current?.abort();request.current=c;setBusy(true);setError("");setRows(null);try{
 const q=new URLSearchParams({workspaceId,tenderId,label:label.trim(),unit:unit.trim()});const res=await fetch("/api/company/tenders/purchase-evidence?"+q,{signal:c.signal,cache:"no-store"});const data=await res.json();if(!res.ok||!Array.isArray(data.samples))throw new Error(data.error||"Błąd odczytu.");if(!c.signal.aborted){setRows(data.samples.slice(0,20));setReason(data.reason);}
 }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");}finally{if(!c.signal.aborted)setBusy(false);}}
 return <details className={s.editor}><summary>Dowody zakupu z własnych faktur</summary><p className={base.muted}>Osobno od stawek kosztorysowych. Wyłącznie jednoznaczny identyczny opis i jednostka karty materiału oraz pozycji faktury, maksymalnie 20 zapisów; brak wyników nie oznacza braku zakupów. Bez przeliczeń walut, jednostek i automatycznego wstawiania cen.</p><button type="button" className={base.button} disabled={busy||label.trim().length<3||!unit.trim()} onClick={search}>{busy?"Sprawdzam…":"Sprawdź zakupy"}</button>
 {error&&<p role="alert">{error}</p>}{rows?.length===0&&<p>{reason==="ambiguous"?"Niejednoznaczna karta materiału.": "Nie znaleziono zgodnego dowodu zakupu."}</p>}{rows?.map(r=><article key={String(r.id)} className={s.scopeCheck}><b>{r.unitPriceNet.toLocaleString("pl-PL",{maximumFractionDigits:4})} {r.currency} netto/{r.unit}</b><p>{String(r.material)} · ilość {r.quantity} {r.unit} · {String(r.date)} · faktura {String(r.invoiceNumber)}, poz. {String(r.lineNumber)}</p></article>)}</details>;
}
