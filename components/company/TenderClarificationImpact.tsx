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
  <p className={styles.muted}>Sugestie z treści odpowiedzi: zgodny zapis numeru pozycji albo pełna fraza nazwy. Nie ustalają zmiany zakresu ani ceny, a powtarzające się numery mogą dotyczyć różnych branż.</p>
  {!request||error?<div><button type="button" className={styles.button} onClick={()=>{setResult(null);setSelected([]);setError("");setRequest(v=>v+1);}}>{error?"Ponów odczyt":"Znajdź powiązania pozycji"}</button></div>:null}
  {request>0&&!result&&!error&&<p role="status">Sprawdzam pozycje zapisanej rewizji…</p>}
  {error&&<p role="alert" className={styles.alert}>{error}</p>}
  {result&&<>
    <p className={styles.muted}>Znaleziono {result.matchedCount} sugestii w {result.scannedCount} sprawdzonych pozycjach.{result.truncated?" Wyniki ograniczone (2000 pozycji, do 30 sugestii).":""}</p>
    {!result.candidates.length&&<p>Brak wystarczająco jednoznacznych dopasowań. Sprawdź również prace pominięte w kosztorysie.</p>}
    {result.candidates.map(c=><article className={styles.listItem} key={c.id}>
      <strong>{c.label}</strong><p>{c.reference||"Brak odwołania w pozycji"} · {c.variants.map(v=>variantLabels[v]).join(", ")}</p>
      <small className={styles.muted}>{c.kind==="ambiguous_position"?"Powtarzający się numer (niejednoznaczny)":c.kind==="position"?"Zgodny numer (wymaga sprawdzenia)":"Zgodna fraza (wymaga sprawdzenia)"}: {c.evidence}</small>
      {canSelect&&<label className={styles.field}><input type="checkbox" name="impactPosition" value={formatImpactLink(c,latest)} checked={selected.includes(c.id)} disabled={!selected.includes(c.id)&&selected.length>=5} onChange={e=>setSelected(old=>e.target.checked?[...old,c.id]:old.filter(id=>id!==c.id))}/>Potwierdzam po sprawdzeniu tej pozycji</label>}
    </article>)}
    {canSelect&&<small className={styles.muted}>Zaznaczenie do 5 sprawdzonych pozycji dołączy identyfikatory do uzasadnienia przy zapisie decyzji. Nie zapisuje zmian w kosztorysie.</small>}
  </>}
 </div>;
}
