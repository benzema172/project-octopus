"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {usePreviewInteraction} from "./usePreviewInteraction";
import {createPortal} from "react-dom";
import {compareHistoricalRate} from "@/lib/tenders/history-rate-comparison";
import type {RateTimeline} from "@/lib/tenders/rate-timeline";
import type {RatePreview} from "@/lib/tenders/rate-preview";
import {ARCHIVE_BASES,type ArchivedRateMatch} from "@/lib/tenders/rate-archive";
type Match=RatePreview|ArchivedRateMatch;
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
type Result={matches:Match[];matched:number;checkedCases:number;checkedRows:number;totalCases:number;archiveSources?:number;archiveRows?:number;totalArchiveSources?:number;partial:boolean;invalid:number;asOf?:string;timeline?:RateTimeline};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
const cost=(n:number|null)=>n===null?"nie wydzielono":money.format(n);
const today=(v:string)=>new Date(v).toLocaleDateString("pl-PL",{timeZone:"Europe/Warsaw"});
function RatePeek({workspaceId,tenderId,row,currentLaborRate,currentUnitCost,catalogueRevision}:{workspaceId:string;tenderId:string;row:{id:string;label:string;unit:string;quantity:number};currentLaborRate?:number;currentUnitCost?:number|null;catalogueRevision?:number}){
 const anchor=useRef<HTMLSpanElement>(null),[pinned,setPinned]=useState(false),[pos,setPos]=useState<{left:number;top?:number;bottom?:number;width:number;maxHeight:number}|null>(null),[data,setData]=useState<Result|null>(null),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 const lastFetch=useRef<{key:string;at:number;retry:number}|null>(null);
 const close=useCallback(()=>setPinned(false),[]);
 const {open,setPanel,setTrigger,focusPanel,enter,leave,focus,blur,dismiss}=usePreviewInteraction({pinned,onDismiss:close});
 const ready=row.label.trim().length>=3&&row.label.length<=250&&row.unit.trim().length>0&&row.unit.length<=24;
 const popupId="rate-peek-"+row.id;
 const params=new URLSearchParams({workspaceId,tenderId,label:row.label,unit:row.unit});if(/^[-a-zA-Z0-9_:]{1,128}$/.test(row.id))params.set("rowId",row.id);
 const url="/api/company/tenders/rate-preview?"+params.toString();
 const fetchKey=url+"|"+(catalogueRevision??0);
 useEffect(()=>{
  if(!open)return;
  function place(){const a=anchor.current?.getBoundingClientRect();if(!a)return;const width=Math.min(465,window.innerWidth-16),below=window.innerHeight-a.bottom-12,above=a.top-12;setPos({left:Math.max(8,Math.min(a.left,window.innerWidth-width-8)),...(below>=250||below>=above?{top:a.bottom+6,maxHeight:Math.max(80,below)}:{bottom:window.innerHeight-a.top+6,maxHeight:Math.max(80,above)}),width});}
  place();window.addEventListener("resize",place);window.addEventListener("scroll",place,true);
  return()=>{window.removeEventListener("resize",place);window.removeEventListener("scroll",place,true);};
 },[open]);
 useEffect(()=>{
  if(!open||!ready)return;
  const last=lastFetch.current;if(last?.key===fetchKey&&last.retry===retry&&Date.now()-last.at<60_000)return;
  const ctrl=new AbortController(),timer=window.setTimeout(async()=>{try{const r=await fetch(url,{signal:ctrl.signal,cache:"no-store"}),b=await r.json();if(!r.ok||!Array.isArray(b.matches))throw Error(b.error??"Błąd odczytu.");if(!ctrl.signal.aborted){lastFetch.current={key:fetchKey,at:Date.now(),retry};setData(b);setError("");}}catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");}},250);
  return()=>{clearTimeout(timer);ctrl.abort();};
 },[open,ready,url,fetchKey,retry]);
 useEffect(()=>{
  if(!open||!pinned)return;
  const refresh=()=>{if(document.visibilityState==="visible"&&Date.now()-(lastFetch.current?.at??0)>=120_000)setRetry(n=>n+1);};
  const timer=window.setInterval(refresh,120_000);
  document.addEventListener("visibilitychange",refresh);return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
 },[open,pinned]);
 if(!ready)return <>{row.label}</>;
 return <><span ref={anchor} className={s.rateAnchor} onPointerEnter={enter} onPointerLeave={leave}>
  <span>{row.label}</span><button ref={setTrigger} type="button" className={s.ratePeekButton} aria-label={"Historia cen: "+row.label} aria-expanded={open} aria-controls={open?popupId:undefined} onFocus={focus} onBlur={blur} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();if(pinned)dismiss(false);else{setPinned(true);focusPanel();}}}} onClick={e=>{if(pinned)dismiss(false);else{setPinned(true);if(e.detail===0)focusPanel();}}}>◷ <span>Historia cen</span></button>
 </span>{open&&pos&&createPortal(<section ref={setPanel} id={popupId} tabIndex={0} onPointerEnter={enter} onPointerLeave={leave} onFocus={focus} onBlur={blur} role="region" aria-label="Historyczne ceny pozycji" className={s.ratePopover} style={pos}>
  <header><strong>Historyczne ceny jednostkowe</strong><button type="button" className={base.button} aria-label="Zamknij podgląd cen" onClick={()=>dismiss(true)}>×</button></header>
  <p>{row.label} · {row.unit}</p>
  {!pinned&&<small>Kliknij „Historia cen”, aby zatrzymać podgląd.</small>}
  {!data&&!error&&<p role="status">Szukam podobnych pozycji w zapisanych kosztorysach…</p>}
  {error&&<p role="alert">{data?"Nie udało się odświeżyć; poniżej ostatni zapis. "+error:error}{pinned&&<button type="button" className={base.button} onClick={()=>{setError("");setRetry(n=>n+1);}}>Ponów</button>}</p>}
  {data&&<><small>{data.asOf&&Number.isFinite(Date.parse(data.asOf))?<>Sprawdzono bazę: {new Date(data.asOf).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"})}. </>:null}Nowe zapisane wyceny i importy są uwzględniane przy odświeżeniu; katalog nie potwierdza sam cen rynkowych.</small>
   {pinned&&<button type="button" className={base.button} onClick={()=>setRetry(n=>n+1)}>Odśwież cennik</button>}
   {data.timeline&&<details className={s.scopeCheck}><summary><strong>Historia tej pozycji ({data.timeline.entries.length})</strong></summary><small>Ostatnie maksymalnie 8 zapisanych rewizji, ta sama pozycja i jednostka. Data zapisu, nie data oferty; nie zmieniamy poprzednich stawek. {data.timeline.partial?"Częściowy odczyt.":""}</small>
   {data.timeline.entries.length?<ul>{data.timeline.entries.map(entry=><li key={entry.revision}>rew. {entry.revision} · {today(entry.savedAt)} · <b>{money.format(entry.direct)}/{entry.unit}</b>{entry.deltaFromPrevious!==null&&entry.deltaFromPrevious!==0?<> · zmiana względem poprzedniej potwierdzonej rew. {entry.deltaFromPrevious>0?"+":""}{money.format(entry.deltaFromPrevious)}</>:null}<small> · {entry.source}</small></li>)}</ul>:<small>Brak wcześniejszych potwierdzonych zapisów tej pozycji.</small>}</details>}
   <small>{data.checkedCases} z {data.totalCases} zapisanych kosztorysów · {data.checkedRows} pozycji. Archiwum: {data.archiveSources??0} z {data.totalArchiveSources??0} dokumentów · {data.archiveRows??0} pozycji. {data.partial?"Podgląd częściowy. ":""}Najwyżej 5 dopasowań. To historyczne kalkulacje netto, nie faktyczne oferty ani dzisiejsze ceny rynkowe.</small>
   {!data.matches.length?<p>{data.totalCases===0&&!(data.totalArchiveSources??0)?"Nie zapisano jeszcze innych kosztorysów w TenderLoop. Importuj lub zapisz dawne kosztorysy, aby zbudować historię.":"Brak porównywalnych potwierdzonych pozycji w sprawdzonym zbiorze. Doprecyzuj materiał, grubość, wymiary lub klasę; ogólny opis nie oznacza zgodnej technologii."}</p>:data.matches.map(m=>{const comparison=compareHistoricalRate(m,currentLaborRate,currentUnitCost);return <article key={m.tenderId+":"+m.rowId} className={s.rateMatch}>
    <div><small data-kind={m.similarity.kind}>{m.similarity.kind==="exact"?"Dokładny opis":"Podobny opis · "+m.similarity.score+"% zgodności słów"}</small><strong>{money.format(m.direct)} / {m.unit}</strong></div>
    <p>{m.label}</p><small>{m.tenderTitle} · {today(m.savedAt)} · {m.origin==="archive"?"archiwalna kalkulacja":("rew. "+m.revision)} · ilość {m.quantity.toLocaleString("pl-PL")} {m.unit}</small>
    <small>{m.origin==="archive"&&"priceBasis" in m?<b>{ARCHIVE_BASES[m.priceBasis]} · nie jest to potwierdzenie złożenia oferty</b>:"Potwierdzona pozycja zapisanej rewizji"}</small>
    <small>Materiał {money.format(m.material)} · R {money.format(m.labor_hours*m.previousLaborRate)} ({money.format(m.previousLaborRate)}/r-g) · sprzęt {cost(m.equipment)} · transport {cost(m.transport)} · utylizacja {cost(m.disposal)} · inne/usługi {cost(m.other)}</small>
    <small>{m.origin==="archive"&&"specialistHours" in m&&m.specialistHours!==null&&m.specialistRate!==null?"Praca specjalistyczna: "+money.format(m.specialistHours*m.specialistRate)+" ("+money.format(m.specialistRate)+"/r-g). ":""}</small>
    <small>{m.documentReference?"Pozycja: "+m.documentReference+" · ":""}Źródło ceny: {m.source}</small>
    {comparison?.adjusted!==null&&comparison?.adjusted!==undefined&&comparison.wageDelta!==0&&<small>Historyczna kalkulacja z bieżącą stawką robocizny {money.format(currentLaborRate!)}/r-g: <b>{money.format(comparison.adjusted)} / {m.unit}</b>. Zmieniono wyłącznie zwykłe R; pozostałe historyczne stawki bez zmian.</small>}
    {comparison?.currentDelta!==null&&comparison?.currentDelta!==undefined&&<small>Bieżąca pozycja względem historycznej kalkulacji po zmianie R: <b>{comparison.currentDelta>0?"+":""}{money.format(comparison.currentDelta)} / {m.unit}</b>. Sprawdź równoważny zakres.</small>}
    {comparison&&!comparison.completeBasis&&<small className={s.priceMissing}>Archiwalny zakres kosztów niepełny lub nierozdzielony — nie porównujemy automatycznie z pełnym kosztem bieżącym.</small>}
    {m.similarity.kind==="similar"&&<small className={s.priceMissing}>Sprawdź zakres i technologię przed użyciem.</small>}
   </article>;})}
   {data.matched>data.matches.length&&<small>Pozostałe dopasowania: {data.matched-data.matches.length}.</small>}
  </>}
  <small>Wyłącznie podgląd. Nie zmieniono Twoich cen.</small>
 </section>,document.body)}</>;
}

export default function TenderRatePeek(props:Parameters<typeof RatePeek>[0]){return <RatePeek key={JSON.stringify([props.workspaceId,props.tenderId,props.row.id,props.row.label,props.row.unit])} {...props}/>;}
