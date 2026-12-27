"use client";
import {useState} from "react";
import {CalendarClock,ExternalLink} from "lucide-react";
import {officialNoticePlanUrl} from "@/lib/tenders/notice-plan-references";
import {NoticeFormalFacts,NoticeFormalExcerpts} from "./TenderNoticeFormalEvidence";
import {latestDailyRun,scanBrief,type ScanBriefRun} from "@/lib/tenders/daily-brief";
import TenderDeadlineBadge from "./TenderDeadlineBadge";
import {formatTenderDeadline} from "../../lib/tenders/offer-review";
import styles from "./TenderLoop.module.css";

const formatDate=(d:string|null|undefined)=>d&&Number.isFinite(Date.parse(d))?new Date(d).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"}):"Nie ustalono";
const number=(n:number|null)=>n===null?"–":n.toLocaleString("pl-PL");
const sourceLabel=(name:string)=>name==="bzp"?"BZP":name==="ted"?"TED":name;
const stateLabel=(status:string)=>({ok:"Pobrano",partial:"Częściowy",error:"Błąd",running:"W toku",cancelled:"Anulowany"}[status]??"Niepotwierdzony");
const locationLabel={inside:"W promieniu",borderline:"Granica promienia",mixed:"Część robót w zasięgu",unknown:"Miejsce do potwierdzenia"};
export function ScanBriefDetails({run,showHighlights=false,onSelect}:{run:ScanBriefRun;showHighlights?:boolean;onSelect?:(id:string)=>void}){
  const b=scanBrief(run);
  const [expanded,setExpanded]=useState(false);
  return <div className={styles.dailyBody}>
    <div className={styles.dailyMetrics}>
      {([["Nowe sprawy",b.created],["Zmiany ogłoszeń",b.updated],["Nowe w promieniu",b.inside],["Nowe do weryfikacji miejsca",b.unknown],["Uzupełnione lokalizacje",b.geoUpdated],["Kolejka lokalizacji",b.queue]] as const).map(([label,n])=><div key={label}><small>{label}</small><strong>{number(n)}</strong></div>)}
    </div>
    {b.localScope&&<p className={styles.notice}>Lokalne źródła: {b.localScope.counties} powiatów, BZP województwa {b.localScope.provinces.join(", ")}, TED miejsca wykonania {b.localScope.nuts.join(", ")}. To prefiltr, nie potwierdzony punkt robót. Zamawiający spoza wybranych województw może nie pojawić się w BZP.</p>}
    <div className={styles.dailySources}>
      {b.sources.map(s=><div key={s.source} title={s.message??undefined}><span>{sourceLabel(s.source)} <b data-tone={s.status}>{stateLabel(s.status)}</b></span><small>{number(s.count)} rekordów źródła</small>{s.message&&s.status!=="ok"&&<small>{s.message}</small>}</div>)}
      {b.noticePlans&&<div><span>Plany wskazane w BZP <b data-tone={b.noticePlans.total>b.noticePlans.items.length?"partial":"neutral"}>{b.noticePlans.total} odnośników</b></span><small>Z lokalnych ogłoszeń, osobno od przeglądu BIP. Wersje wskazane przez zamawiających, niekoniecznie najnowsze.</small></div>}
      {b.csv.state&&<div><span>Open Nexus <b data-tone={b.csv.status??"unknown"}>{b.csv.state==="duplicate"?"Godzina już zapisana":b.csv.status?stateLabel(b.csv.status):b.csv.state==="disabled"?"Wyłączony":"Niepotwierdzony"}</b></span><small>Dotyczy jednej godziny, nie pełnego dnia · {number(b.csv.accepted)} rekordów</small></div>}
      {b.plans.length>0&&<div><span>Plany BIP <b data-tone={b.plans.some(p=>p.status==="unavailable"||p.indexStatus==="unavailable")?"partial":"ok"}>{b.plans.filter(p=>p.status==="found").length}/{b.plans.length} z linkami</b></span><small>{b.plans.map(p=>p.label+": "+(p.status==="unavailable"?"niedostępny":number(p.references)+" odnośników"+(p.indexStatus==="unavailable"?" (częściowo)":""))).join(" · ")}</small></div>}
    </div>
    <p className={styles.muted}>Liczby źródeł dotyczą pobranych rekordów, a nie liczby lokalnych postępowań. Nowe graniczne: {number(b.borderline)} · mieszane: {number(b.mixed)}. „–” oznacza brak pomiaru.{b.budgetDeferred!==null&&<> Odłożone z powodu limitu odczytu: {b.budgetDeferred} (bez zużycia prób).</>}</p>
    {(b.status==="partial"||b.status==="error"||b.geoBlocked||!!b.queueOverflow||!!b.queueFailed||!!b.reviewFailed||!!b.failed||!!b.revisionConflicts)&&<p className={styles.notice}>Odczyt lub weryfikacja nie są kompletne.{b.geoBlocked?" Usługa lokalizacji przerwała odczyty.":""}{b.failed? " Błędy przetwarzania: "+b.failed+".":""}{b.revisionConflicts?" Niejednoznaczne zmiany terminów: "+b.revisionConflicts+". Zachowano dotychczasowe dane albo odłożono nową sprawę do weryfikacji.":""}{b.queueOverflow?" Poza limitem kolejki: "+b.queueOverflow+".":""}{b.queueFailed?" Błędy kolejki: "+b.queueFailed+".":""}{b.reviewFailed?" Błędy weryfikacji miejsc: "+b.reviewFailed+".":""} Nie traktuj braku wyniku jak braku przetargów.</p>}
    {showHighlights&&<div className={styles.dailyHighlights}><h3>Najważniejsze sprawy z tego skanu</h3>{b.highlights.total===null?<p className={styles.muted}>Ten przebieg nie zapisał listy spraw. Starsze skany dostępne w historii.</p>:b.highlights.items.length===0?<p className={styles.muted}>Nie zapisano nowych spraw ani zmian ogłoszeń w tym przebiegu.</p>:<>
      <p className={styles.muted}>Migawka z chwili skanu · {Math.min(b.highlights.items.length,expanded?12:5)} z {b.highlights.total} spraw. Najpierw zmiany ogłoszeń, następnie zasięg i termin. Aktualne dane po otwarciu karty.</p>
      {b.highlights.items.slice(0,expanded?12:5).map(item=><article key={item.id} className={styles.dailyRow}><div><span className={styles.dailyKind} data-kind={item.kind}>{item.kind==="new"?"Nowe":"Zmiana ogłoszenia"}</span><b>{item.title}</b><small>{item.source.toUpperCase()} · {item.location?locationLabel[item.location]:"Sprawdź aktualne miejsce"}{item.workLocation?" · "+item.workLocation:""}</small>{item.industries.length>0&&<small>Wskazówka branżowa: {item.industries.join(", ")}</small>}{item.plan&&<small>Plan wskazany w ogłoszeniu: <a href={officialNoticePlanUrl(item.plan.ref)??"#"} target="_blank" rel="noreferrer">{item.plan.ref}</a>{item.plan.positions.length?" · poz. "+item.plan.positions.join(", "):""} · nie jest budżetem</small>}{item.formal&&<><small>Odczyt pierwotnego ogłoszenia BZP · do potwierdzenia w SWZ</small><NoticeFormalFacts evidence={item.formal}/><details className={styles.quickFactDisclosure}><summary>Fragmenty warunków i wizji</summary><NoticeFormalExcerpts evidence={item.formal}/></details></>}</div><div><small>Oferty: <b>{formatTenderDeadline(item.deadline)}</b></small>{item.previousDeadline&&item.previousDeadline!==item.deadline&&<small>Poprzednio: {formatTenderDeadline(item.previousDeadline)}</small>}<TenderDeadlineBadge date={item.deadline}/></div><div className={styles.dailyActions}>{onSelect&&<button type="button" className={styles.button} onClick={()=>onSelect(item.id)}>Otwórz aktualną kartę</button>}<a className={styles.button} href={item.sourceUrl} target="_blank" rel="noreferrer">Źródło <ExternalLink size={12}/></a>{item.changeSourceUrl&&<a className={styles.button} href={item.changeSourceUrl} target="_blank" rel="noreferrer">Zmiana terminu <ExternalLink size={12}/></a>}</div></article>)}{b.highlights.items.length>5&&<button type="button" className={styles.button} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?"Pokaż pierwsze 5":"Pokaż kolejne "+(b.highlights.items.length-5)}</button>}
    </>}</div>}
  </div>;
}
export default function TenderDailyBrief({runs,onSelect,onScanner}:{runs:readonly ScanBriefRun[];onSelect:(id:string)=>void;onScanner:()=>void}){
  const run=latestDailyRun(runs),b=run?scanBrief(run):null;
  return <section className={styles.dailyBrief} aria-label="Wieczorny raport przetargowy"><header><div className={styles.dailyHeading}><CalendarClock size={20} aria-hidden="true"/><div><h2>Wieczorny raport</h2><p>{b?formatDate(b.at):"Brak dziennego skanu w dostępnej historii"}{b?.scope.area&&b.scope.radius!==null?" · "+b.scope.area+" + "+b.scope.radius+" km":""}</p></div></div><div className={styles.dailyActions}>{b&&<span className={styles.dailyStatus} data-tone={b.status}>{b.statusLabel}</span>}<button type="button" className={styles.button} onClick={onScanner}>Źródła i historia</button></div></header>
    {run?<ScanBriefDetails run={run} showHighlights onSelect={onSelect}/>:<p className={styles.muted}>Codzienny raport pojawi się po zapisanym skanie o 20:00. Nie uruchamiamy dodatkowego pobrania.</p>}
  </section>;
}
