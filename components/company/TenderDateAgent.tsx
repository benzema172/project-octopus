"use client";
import {useState} from "react";
import type {TenderDateAgentResult,TenderDateValue,TenderDateKind} from "@/lib/tenders/date-agent-types";
import s from "./TenderLoop.module.css";

const labels:Record<TenderDateKind,string>={offer:"Składanie ofert",opening:"Otwarcie ofert",questions:"Pytania",visit:"Wizja lokalna",binding:"Związanie ofertą"};
const comparisons={matches:"Zgodne z kartą",same_day:"Zgodny dzień; godzina niepotwierdzona",differs:"Różni się od karty — sprawdź źródło",unrecorded:"Nie zapisano w karcie",not_comparable:"Oddzielny rodzaj terminu"};
const dateFormat=new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"short",timeStyle:"short"});
const show=(v:TenderDateValue)=>v.instant?dateFormat.format(new Date(v.instant)):v.day.split("-").reverse().join(".")+" · godzina nieustalona";
export default function TenderDateAgent({result,visibleDocumentIds,onDocument}:{result:TenderDateAgentResult;visibleDocumentIds:readonly string[];onDocument:(id:string)=>void}){
 const [expanded,setExpanded]=useState(false),visible=new Set(visibleDocumentIds);
 return <section className={s.scopeAgent} aria-label="Agent terminów i zmian">
  <div className={s.toolbar}><strong>Agent terminów i zmian</strong><small>{result.coverage.partial?"Odczyt częściowy":"Zapisane wyciągi przejrzane"}</small></div>
  <small>{result.review.matches} zgodnych · {result.review.different} innych · {result.review.changes} jawnych zmian · {result.review.dayOnly} bez godziny.</small>
  <p className={s.muted}>Rozróżniamy składanie i otwarcie ofert, pytania, wizję oraz związanie ofertą. Porównanie z kartą nie zmienia terminu bez potwierdzonego źródła.</p>
  {result.conflicts.length>0&&<p role="status" className={s.notice}>Różne aktualne zapisy: {result.conflicts.map(k=>labels[k]).join(", ")}. Nie wybieramy ostatniej daty z tekstu.</p>}
  {result.coverage.reasons.length>0&&<p role="status" className={s.notice}>{result.coverage.reasons.join(" ")}</p>}
  {result.evidence.length===0?<small>Brak jednoznacznego terminu w dostępnych wyciągach.</small>:<details className={s.scopeEvidence}><summary>Dowody terminów ({result.coverage.shown}{result.coverage.found>result.coverage.shown?" z "+result.coverage.found:""})</summary>
   {(expanded?result.evidence:result.evidence.slice(0,6)).map(e=><article key={e.id} className={s.listItem}>
    <strong>{labels[e.kind]} · {show(e.value)}</strong>
    {e.before&&<small>Przed zmianą: {show(e.before)} → po zmianie: {show(e.value)}</small>}
    <small>{e.title} · v{e.version} · {e.page===null?"strona nieustalona":"strona "+e.page} · znak {e.offset+1}</small>
    <blockquote className={s.body}>{e.quote}</blockquote>
    <small>{e.superseded?"Wcześniejszy termin powiązany z jawną zmianą; nie bieżąca kandydatura":comparisons[e.comparison]}</small>
    <div className={s.actions}>{visible.has(e.documentId)?<button type="button" className={s.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>:<small>Wersja poza bieżącym zestawem.</small>}{e.sourceUrl?<a className={s.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>:<small>Brak odsyłacza do źródła.</small>}</div>
   </article>)}
   {result.evidence.length>6&&<button type="button" className={s.button} onClick={()=>setExpanded(v=>!v)}>{expanded?"Zwiń cytaty":"Pokaż pozostałe dowody"}</button>}
  </details>}
 </section>;
}
