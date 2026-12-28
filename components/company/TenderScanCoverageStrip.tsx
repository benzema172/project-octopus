'use client';
import type {ReactNode} from 'react';
import type {ScanBriefRun} from '@/lib/tenders/daily-brief';
import {scanBrief} from '@/lib/tenders/daily-brief';
import styles from './TenderLoop.module.css';
const object=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const n=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0?x:null;
export default function TenderScanCoverageStrip({run,onSources,activity}:{run:ScanBriefRun;onSources:()=>void;activity?:ReactNode}){
 const s=scanBrief(run),summary=object(run.summary),bip=object(summary.localBipIndexes),hist=object(summary.sourceHistoryNexus),recheck=object(summary.originalFactRecheck);
 const rs=Array.isArray(bip.results)?bip.results.map(object):null;
 const checked=rs?.filter(r=>r.status==='checked').length,limited=rs?.filter(r=>r.limited===true).length,unavailable=rs?.filter(r=>r.status==='unavailable').length;
 const days=Array.isArray(hist.days)?hist.days.map(object).filter(d=>typeof d.day==='string'&&n(d.hours)!==null&&n(d.full)!==null&&n(d.stale)!==null).sort((a,b)=>String(b.day).localeCompare(String(a.day))):[];
 const last=days[0],sourceLabel=s.sources.map(x=>`${x.source.toUpperCase()} ${x.status==='ok'?'odczyt':x.status==='partial'?'częściowy':'niepotwierdzony'} ${x.count??'?'}`).join(' · ');
 const compact=`${rs?`BIP ${checked}/${rs.length}`:"BIP ?"} · ${last?`CSV ${last.full}/${last.hours} pełnych okien`:"CSV ?"}`;
 return <section className={`${s.status==='ok'?styles.panel:styles.notice} ${styles.scanStrip}`} aria-label="Świeżość i pokrycie źródeł" data-tender-coverage-strip="true">
   <div className={styles.scanStripLine}><span className={styles.scanStripStatus}><strong>Skan {s.day??'dziennego zakresu'}: {s.status==="running"?"Zgłoszony · brak zakończenia":s.statusLabel}</strong>{activity}</span><button className={styles.button} type="button" onClick={onSources}>Sprawdź źródła</button></div>
   <details className={styles.scanStripDetails}><summary><span>Pokrycie: {compact}</span></summary>{s.status!=='ok'&&<small>Brak nowych wyników nie potwierdza pełnego pokrycia rynku.</small>}<p>{sourceLabel||'Brak potwierdzonych odczytów'} · {rs?`BIP ${checked}/${rs.length} dostępnych (${limited} ograniczonych, ${unavailable} niedostępnych, ${n(bip.deferred)??'?'} odroczonych)`:'BIP: brak potwierdzenia'}{last?` · CSV ${last.day}: ${last.full}/${last.hours} pełnych okien, ${last.stale} nieaktualnych`:' · CSV: brak potwierdzenia pełnego dnia'}</p>{n(recheck.checked)!==null&&<small>Uzupełnianie danych BZP: {n(recheck.checked)}/{n(recheck.selected)??"?"} sprawdzonych · {n(recheck.amountUpdated)??0} kwot · {n(recheck.planReferences)??0} odnośników do planu{n(recheck.unavailable)?" · źródło niedostępne":""}.</small>}</details>
 </section>
}
