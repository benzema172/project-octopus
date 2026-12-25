"use client";
import {useEffect,useState} from "react";
import type {PersonalProfile} from "@/lib/tenders/personal-profiles";
import {DECISION_REASONS,parseQualityReasons,profileQuality,type DecisionReason,type QualityHistory,type ReasonMap} from "@/lib/tenders/profile-quality";
import s from "./TenderRotationSettings.module.css";
import styles from "./TenderPersonalProfiles.module.css";
type Data={scope:string;history:QualityHistory};
const labels={match:"Trafienie",excluded:"Wykluczenie",unknown:"Nieustalone",no_match:"Poza regułą"} as const;
const timestamp=(at:string)=>new Date(at).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"short",timeStyle:"short"});
function reasonSummary(reasons:ReturnType<typeof profileQuality>["total"]["reasons"]){
 return Object.entries(reasons).map(([k,n])=>(k==="unrecorded"?"Bez podanej przyczyny":DECISION_REASONS[k as DecisionReason])+": "+n).join(" · ")||"Brak trafień";
}
export default function TenderProfileQuality({workspaceId,profile,onSelect}:{workspaceId:string;profile:PersonalProfile;onSelect:(id:string)=>void}){
 const [open,setOpen]=useState(false),[data,setData]=useState<Data|null>(null),[reasons,setReasons]=useState<ReasonMap>({}),[error,setError]=useState(""),[storageError,setStorageError]=useState(""),[generation,setGeneration]=useState(0);
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  fetch("/api/company/tenders/profile-quality?workspaceId="+encodeURIComponent(workspaceId),{signal:controller.signal,cache:"no-store"}).then(async r=>{
   const d=await r.json() as Data&{error?:string};if(!r.ok)throw Error(d.error??"Nie udało się odczytać.");
   if(!/^[a-f0-9-]{36}$/i.test(d.scope)||!d.history||!Array.isArray(d.history.rows)||d.history.rows.length>200||!Number.isFinite(Date.parse(d.history.asOf)))throw Error("Nieprawidłowe dane jakości.");
   if(controller.signal.aborted)return;
   setData(d);setError("");try{setReasons(parseQualityReasons(JSON.parse(localStorage.getItem("tender-profile-quality:v1:"+workspaceId+":"+d.scope)??"{}")));setStorageError("");}catch{setReasons({});setStorageError("Nie udało się odczytać lokalnych przyczyn.");}
  }).catch(e=>{if(!controller.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Błąd odczytu.");}});
  return()=>controller.abort();
 },[open,workspaceId,generation]);
 const quality=data?profileQuality(profile,data.history,reasons):null;
 function reason(eventId:string,value:string){
  if(!data||!data.history.rows.some(r=>r.eventId===eventId))return;
  const next={...reasons};if(value&&Object.hasOwn(DECISION_REASONS,value))next[eventId]=value as DecisionReason;else delete next[eventId];
  // Retain shortest bounded set of current actual decision IDs, not user-entered free text.
  const allowed=new Set(data.history.rows.map(r=>r.eventId));
  const parsed=parseQualityReasons(Object.fromEntries(Object.entries(next).filter(([id])=>allowed.has(id))));
  try{localStorage.setItem("tender-profile-quality:v1:"+workspaceId+":"+data.scope,JSON.stringify(parsed));setReasons(parsed);setStorageError("");}catch{setStorageError("Nie zapisano przyczyny. Pamięć przeglądarki jest niedostępna.");}
 }
 return <details className={styles.qualityPanel} onToggle={e=>{setOpen(e.currentTarget.open);if(!e.currentTarget.open){setData(null);setReasons({});setError("");}}}>
  <summary className={s.summary}><span><b>Jakość profilu</b><small>Sprawdź własne decyzje według zapisanych dziś reguł</small></span></summary>
  <p className={s.muted}>To ponowne dopasowanie aktualnych reguł i aktualnych tytułów/CPV do Twoich zapisanych decyzji. Nie dowodzi, że ten profil wygenerował dawny alert, ani nie mierzy pokrycia źródeł. Reguły składowe liczone niezależnie; nie sumuj ich w jeden wynik.</p>
  {open&&<><button type="button" className={s.button} onClick={()=>{setData(null);setReasons({});setError("");setGeneration(n=>n+1);}}>Odśwież decyzje</button>
   {error&&<p role="alert" className={s.error}>{error}</p>}
   {!data&&!error&&<p role="status" className={s.muted}>Odczytuję historię decyzji…</p>}
   {data&&quality&&<>
    <p className={data.history.truncated?s.warning:s.muted}>{data.history.rows.length} jednoznacznych własnych decyzji · {data.history.events} zdarzeń w próbce · {data.history.omitted} pominiętych spraw (stan niepotwierdzony lub brak decyzji) · {timestamp(data.history.asOf)}. {data.history.truncated?"Historia ograniczona do 200 zdarzeń.":"Odczytano dostępne zdarzenia w limicie."}</p>
    <div className={s.metrics}>
     <div><small>Zaakceptowane trafienia</small><strong>{quality.total.accepted}</strong></div>
     <div><small>Odrzucone trafienia</small><strong>{quality.total.rejected}</strong></div>
     <div><small>Nieustalone / wykluczone / poza</small><strong>{quality.total.unknown} / {quality.total.excluded} / {quality.total.outside}</strong></div>
    </div>
    <p className={s.muted}>Przyczyny decyzji (uzupełnione ręcznie): {reasonSummary(quality.total.reasons)}.</p>
    <div className={styles.qualityRules}>{quality.metrics.map(m=><article className={styles.qualityRule} key={m.key}><b>{m.label}</b><small>Trafienia: {m.accepted} zaakcept. · {m.rejected} odrzuconych · {m.unknown} nieustal. · {m.outside} poza regułą</small><small>{reasonSummary(m.reasons)}</small></article>)}</div>
    <p className={s.muted}>Uzupełnij rzeczywisty powód własnej decyzji (nie powód dopasowania). Kategoria jest prywatną adnotacją w tej przeglądarce, dla konta i firmy; nie synchronizuje się i nie zmienia statusu sprawy. Nie wpisuj danych wrażliwych.</p>
    {storageError&&<p role="alert" className={s.error}>{storageError}</p>}
    <div className={styles.list}>{quality.decisions.map(({decision:d,result,why})=><article key={d.eventId} className={styles.row}><div><b>{d.title}</b><small>{d.kind==="accepted"?"Zaakceptowano":"Odrzucono"} · {timestamp(d.at)} · {labels[result]}: {why}</small><label className={s.field}>Powód decyzji<select value={reasons[d.eventId]??""} onChange={e=>reason(d.eventId,e.target.value)}><option value="">Nie podano</option>{Object.entries(DECISION_REASONS).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></div><button type="button" className={s.button} onClick={()=>onSelect(d.id)}>Otwórz</button></article>)}</div>
    {!quality.decisions.length&&<p className={s.muted}>Brak wystarczających dowodów decyzji. Nie oceniaj jakości profilu z pustej próbki.</p>}
   </>}
  </>}
 </details>;
}
