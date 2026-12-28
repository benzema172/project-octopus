"use client";
import {useEffect,useState} from "react";
import styles from "./TenderLoop.module.css";
import {mapClarificationImpact,formatImpactLink} from "@/lib/tenders/clarification-impact";
const variantLabels:Record<string,string>={boq:"Przedmiar",design:"Projekt",full:"FULL"};
type Result=ReturnType<typeof mapClarificationImpact>;
export default function TenderClarificationImpact({workspaceId,tenderId,excerpt,latest,canSelect}:{workspaceId:string;tenderId:string;excerpt?:string;latest:number;canSelect:boolean}){
 const [request,setRequest]=useState(0),[result,setResult]=useState<Result|null>(null),[error,setError]=useState(""),[selected,setSelected]=useState<string[]>([]);
 useEffect(()=>{
  if(!request||!latest)return;
  const controller=new AbortController();
  fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"estimate"}),{cache:"no-store",signal:controller.signal})
   .then(async r=>{if(!r.ok)throw Error("Nie udało się odczytać wyceny.");const data=await r.json();if(data.estimates?.revision!==latest)throw Error("Rewizja wyceny zmieniła się. Wczytaj ponownie kartę.");if(!Array.isArray(data.estimates.rows))throw Error("Nieprawidłowe dane wyceny.");return mapClarificationImpact(excerpt,data.estimates.rows);})
   .then(v=>{if(!controller.signal.aborted){setResult(v);setError("");}})
   .catch((e:unknown)=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");});
  return()=>controller.abort();
 },[request,latest,workspaceId,tenderId,excerpt]);
 if(!latest||!excerpt?.trim())return <small className={styles.muted}>Brak zapisanej wyceny lub treści odpowiedzi do powiązania pozycji.</small>;
 return <div className={styles.stack}>
  <h4>Pozycje kosztorysu do sprawdzenia · rew. {latest}</h4>
  <p className={styles.muted}>Agent rozdziela pytanie od odpowiedzi, wskazuje pozycje i proponuje kontrole ilości, materiałów oraz robót pomocniczych. Niczego nie zmienia automatycznie.</p>
  {!request||error?<div><button type="button" className={styles.button} onClick={()=>{setResult(null);setSelected([]);setError("");setRequest(v=>v+1);}}>{error?"Ponów odczyt":"Znajdź powiązania pozycji"}</button></div>:null}
  {request>0&&!result&&!error&&<p role="status">Sprawdzam pozycje zapisanej rewizji…</p>}
  {error&&<p role="alert" className={styles.alert}>{error}</p>}
  {result&&<>
    <p className={styles.muted}>Znaleziono {result.matchedCount} sugestii w {result.scannedCount} sprawdzonych pozycjach.{result.truncated?" Wyniki ograniczone (2000 pozycji, do 30 sugestii).":""}</p>
    {result.checks.length>0&&<details className={styles.auditGroup} open={!result.candidates.length}>
      <summary>Kontrole wynikające z odpowiedzi ({result.checks.length})</summary>
      <ul>{result.checks.map((check,i)=><li key={i}><strong>{check.label}</strong><p className={styles.body}>{check.quote}</p></li>)}</ul>
      <small className={styles.muted}>Sprawdź też zakres nieujęty w pozycjach. Cytat to przesłanka do kontroli, nie potwierdzenie rozliczenia.</small>
    </details>}
    {!result.candidates.length&&<p>Brak wystarczająco jednoznacznych dopasowań. Sprawdź również prace pominięte w kosztorysie.</p>}
    {result.candidates.map(c=><article className={styles.listItem} key={c.id}>
      <strong>{c.label}</strong><p>{c.reference||"Brak odwołania w pozycji"} · {c.variants.map(v=>variantLabels[v]).join(", ")}</p>
      <small className={styles.muted}>{c.kind==="ambiguous_position"?"Powtarzający się numer (niejednoznaczny)":c.kind==="position"?"Zgodny numer (wymaga sprawdzenia)":"Zgodna fraza (wymaga sprawdzenia)"}: {c.evidence}</small>
      {c.review&&<div className={styles.notice}>
        <strong>{c.review.kind==="already"?"Ilość zgodna z odpowiedzią":c.review.kind==="quantity"?"Propozycja korekty ilości": "Sprawdź rozbieżność rewizji"}</strong>
        {c.review.current!==undefined&&c.review.proposed!==undefined&&<p>{c.review.current.toLocaleString("pl-PL")} → {c.review.proposed.toLocaleString("pl-PL")} {c.review.unit} · różnica {(c.review.proposed-c.review.current).toLocaleString("pl-PL",{maximumFractionDigits:4,signDisplay:"exceptZero"})} {c.review.unit}</p>}
        <p className={styles.body}>{c.review.source}</p><small>{c.review.note} Kwota nie została przeliczona.</small>
      </div>}
      {canSelect&&<label className={styles.field}><input type="checkbox" name="impactPosition" value={formatImpactLink(c,latest)} checked={selected.includes(c.id)} disabled={!selected.includes(c.id)&&selected.length>=5} onChange={e=>setSelected(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/>Potwierdzam po sprawdzeniu tej pozycji</label>}
    </article>)}
    {canSelect&&<small className={styles.muted}>Zaznaczenie do 5 sprawdzonych pozycji dołączy identyfikatory do uzasadnienia przy zapisie decyzji. Nie zapisuje zmian w kosztorysie.</small>}
  </>}
 </div>;
}
