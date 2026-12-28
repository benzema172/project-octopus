"use client";
import {useEffect,useState} from "react";
import styles from "./TenderLoop.module.css";
import briefStyles from "./TenderIntelligence.module.css";
import {tenderDecisionBrief} from "@/lib/tenders/decision-brief";
import {readEstimateReadiness,type EstimateReadiness} from "@/lib/tenders/estimate-readiness";
import TenderActivityMark from "./TenderActivityMark";
import type {TenderDetailView} from "./tender-workspace-view";
type Props={input:Parameters<typeof tenderDecisionBrief>[0];workspaceId:string;tenderId:string;caseVersion:string;now:number;onNavigate:(view:TenderDetailView,anchor?:string)=>void};
const variantNames={boq:"Przedmiar",design:"Projekt",full:"FULL"};
const money=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderDecisionBrief({input,workspaceId,tenderId,caseVersion,now,onNavigate}:Props){
 const revision=input.estimateRevision,eligible=["detailed","priced"].includes(input.status)&&revision>0;
 const [result,setResult]=useState<{key:string;data:EstimateReadiness|null;error?:string}|null>(null),[attempt,setAttempt]=useState(0);
 const key=[workspaceId,tenderId,caseVersion,revision,attempt].join(":");
 useEffect(()=>{
  if(!eligible)return;
  const controller=new AbortController();
  fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"estimate-readiness",revision:String(revision)}),{cache:"no-store",signal:controller.signal})
   .then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error??"Nie udało się potwierdzić rewizji.");const data=readEstimateReadiness(b.readiness,revision);if(!data)throw Error("Otrzymano nieaktualny lub nieprawidłowy opis rewizji.");return data;})
   .then(data=>{if(!controller.signal.aborted)setResult({key,data});})
   .catch((e:unknown)=>{if(!controller.signal.aborted)setResult({key,data:null,error:e instanceof Error?e.message:"Błąd odczytu."});});
  return()=>controller.abort();
 },[key,eligible,workspaceId,tenderId,revision]);
 const actual=result?.key===key?result:null;
 const brief=tenderDecisionBrief({...input,...(eligible?{estimateReview:actual?.data?{state:"current",data:actual.data}:actual?.error?{state:"unavailable"}:{state:"pending"}}:{})},now);
 const firstCount=Math.min(brief.items.length,Math.max(4,brief.urgent+2));
 const rows=(items:typeof brief.items)=><ul className={briefStyles.rows}>{items.map(item=><li key={item.id} data-level={item.level}><div><strong>{item.title}</strong><p>{item.description}</p></div><button type="button" className={styles.button} aria-label={"Sprawdź: "+item.title} onClick={()=>onNavigate(item.target,item.anchor)}>Sprawdź</button></li>)}</ul>;
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Centrum decyzji">
  <div className={styles.toolbar}><h3>Centrum decyzji</h3><span className={briefStyles.badge} data-level={brief.urgent?"urgent":brief.review?"review":"info"}>{brief.closed?"Zakończony etap":brief.urgent?"Pilne sprawdzenie":brief.review?"Do weryfikacji":"Brak wykrytych sygnałów"}</span></div>
  <div className={briefStyles.metrics}><div data-level="info"><strong>{brief.checked}/{brief.total}</strong><small>Sprawdzenia formalne</small></div><div data-level="urgent"><strong>{brief.urgent}</strong><small>Pilne</small></div><div data-level="review"><strong>{brief.review}</strong><small>Do weryfikacji</small></div></div>
  <p className={styles.muted}>Kontrola dowodów, dokumentów, terminów i zapisanych wycen. Nie zastępuje pełnej analizy SWZ ani decyzji o starcie.</p>
  {eligible&&!actual&&<small role="status"><TenderActivityMark label="Kontrola bieżącej rewizji" detail="Oczekiwanie na wynik obliczeń zapisanych trzech wariantów."/> Sprawdzam rew. {revision}…</small>}
  {eligible&&actual?.error&&<p role="alert" className={styles.notice}>{actual.error} <button type="button" className={styles.button} onClick={()=>setAttempt(n=>n+1)}>Ponów kontrolę wyceny</button></p>}
  {brief.estimate&&<details className={styles.auditGroup}><summary>Trzy zapisane warianty · rew. {brief.estimate.revision} · {brief.estimate.errors+brief.estimate.warnings} uwag</summary><ul className={briefStyles.rows}>{brief.estimate.variants.map(v=><li key={v.variant} data-level={v.status==="incomplete"?"urgent":v.status==="review"?"review":"info"}><div><strong>{variantNames[v.variant]} · {v.status==="incomplete"?"Niekompletny":v.status==="review"?"Uwagi":"Kalkulacja kompletna"}</strong><p>{v.directCost===null?"Częściowy subtotal: "+money(v.subtotal):"Koszt bezpośredni: "+money(v.directCost)} netto · {v.priced} wycenionych / {v.pending} bez ceny</p></div></li>)}</ul><small>Stan zapisanej rewizji, nie szkicu. Subtotal nie jest sumą niepełnego wariantu.</small></details>}
  {brief.items.length?<>{rows(brief.items.slice(0,firstCount))}{brief.items.length>firstCount&&<details className={styles.auditGroup}><summary>Pozostałe do sprawdzenia ({brief.items.length-firstCount})</summary>{rows(brief.items.slice(firstCount))}</details>}</>:<p className={styles.muted}>{brief.closed?"Nie wyliczamy otwartych ryzyk dla zamkniętego etapu.":"Brak sygnałów w zapisanych danych; nadal sprawdź źródła i wymagania."}</p>}
 </section>;
}
