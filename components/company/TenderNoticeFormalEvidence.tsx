"use client";
import {type NoticeFormalEvidence,type NoticeFlag,readNoticeFormalEvidence} from "@/lib/tenders/notice-formal";
import styles from "./TenderLoop.module.css";

const flag=(value:NoticeFlag)=>({yes:"Tak",no:"Nie",unknown:"Nie ustalono"}[value]);
const money=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
type NoticeEvent={kind:string;detail?:unknown};
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
const canonical=(url:unknown)=>typeof url==="string"&&/^https:\/\/ezamowienia\.gov\.pl\/mo-client-board\/bzp\/notice-details\/(?:id\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|\d{4}%2FBZP%20\d{8}%2F01)$/i.test(url)?url:null;
export function originalFormalEvent(events:readonly NoticeEvent[]){
 const row=events.find(e=>e.kind==="source_added"&&obj(e.detail).original_formal_evidence),d=obj(row?.detail);
 const evidence=readNoticeFormalEvidence(d.original_formal_evidence),source=canonical(d.source_url),id=typeof d.notice_external_id==="string"&&/^\d{4}\/BZP \d{8}\/01$/.test(d.notice_external_id)?d.notice_external_id:null;
 return evidence&&source&&id?{evidence,source,id}:null;
}
export function NoticeFormalFacts({evidence}:{evidence:NoticeFormalEvidence}){
 return <div className={styles.noticeFormalFacts}>
   <span><small>Wadium · 6.4</small><b>{flag(evidence.wadium)}{evidence.wadiumAmount!==null?" · "+money(evidence.wadiumAmount):evidence.wadium==="yes"?" · kwota nieustalona":""}</b></span>
   <span><small>Warunki udziału · 5.3</small><b>{flag(evidence.participation)}</b></span>
   <span><small>Zabezpieczenie · 6.5</small><b>{flag(evidence.security)}</b></span>
   <span><small>Oferty częściowe · 4.1.8</small><b>{flag(evidence.lots)}</b></span>
   <span><small>Wizja lokalna</small><b>{evidence.visit?"Wzmianka w ogłoszeniu":"Nie ustalono"}</b></span>
 </div>;
}
export function NoticeFormalExcerpts({evidence}:{evidence:NoticeFormalEvidence}){
 const excerpts=[...(evidence.wadiumQuote?[evidence.wadiumQuote]:[]),...evidence.qualifications,...(evidence.visit?[evidence.visit]:[])];
 return excerpts.length?<div className={styles.noticeFormalExcerpts}>{excerpts.map((e,i)=><div key={e.field+"-"+i}><small>BZP {e.field} · {e.fragment?"fragment":"odczyt pola"}</small><p>{e.text}</p></div>)}</div>:<p className={styles.muted}>Nie znaleziono wystarczająco jednoznacznego fragmentu. Sprawdź ogłoszenie i SWZ.</p>;
}
export default function TenderNoticeFormalEvidence({events,changed}:{events:readonly NoticeEvent[];changed:boolean}){
 const row=originalFormalEvent(events);if(!row)return null;
 return <section className={styles.dailyBrief} aria-label="Odczyt pierwotnego ogłoszenia BZP"><header><div><h3>Odczyt warunków z ogłoszenia BZP</h3><p className={styles.muted}>{row.id} · sam odczyt, nie decyzja o spełnianiu wymagań.</p></div><a className={styles.button} href={row.source} target="_blank" rel="noreferrer">Otwórz źródło ↗</a></header>
   {changed?<p className={styles.notice}>Zarejestrowano późniejsze zmiany lub wyjaśnienia. Poniższe dane z pierwotnego ogłoszenia mogą być nieaktualne; zweryfikuj aktualną dokumentację.</p>:<p className={styles.muted}>Dane z pierwotnego ogłoszenia. Nie zastępują pełnej SWZ i aktualnych wyjaśnień. Brak wzmianki nie oznacza braku warunku.</p>}
   <NoticeFormalFacts evidence={row.evidence}/><NoticeFormalExcerpts evidence={row.evidence}/>
 </section>;
}
