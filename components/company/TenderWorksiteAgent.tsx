"use client";
import {useState} from "react";
import type {WorksiteAgentResult} from "@/lib/tenders/worksite-agent-types";
import s from "./TenderLoop.module.css";

const kinds={explicit:"Jawne miejsce robót",narrative:"Opis miejsca robót",parcel:"Działka / obręb",area:"Obszar robót"};
const status:Record<string,string>={located:"Miejscowość / punkt źródłowy",pending:"Do weryfikacji",ambiguous:"Niejednoznaczne",area:"Obszar — bez jednej pinezki",multi_site:"Wiele miejsc",missing:"Brak rozpoznanej miejscowości",provider_error:"Odczyt niekompletny"};
const comparisons={same_locality:"Zgodna miejscowość z rejestrem — nie potwierdza dokładnego adresu",other_locality:"Inna miejscowość — sprawdź, czy kolejna część lub zmiana",not_comparable:"Brak podstawy do porównania",not_stored:"Kandydat do weryfikacji — brak punktu w rejestrze"};
export default function TenderWorksiteAgent({result,visibleDocumentIds,onDocument}:{result:WorksiteAgentResult;visibleDocumentIds:readonly string[];onDocument:(id:string)=>void}){
 const [expanded,setExpanded]=useState(false),visible=new Set(visibleDocumentIds);
 return <section className={s.scopeAgent} aria-label="Agent miejsca robót z dokumentów">
  <div className={s.toolbar}><strong>Agent miejsca robót · GUGiK PRNG</strong><small>{result.coverage.partial?"Odczyt częściowy":"Zapisane wyciągi przejrzane"}</small></div>
  <p className={s.muted}>Rozpoznaje wskazane miejsce realizacji, nie adres siedziby zamawiającego. Nie zapisuje automatycznie pinezki z niepotwierdzonego wyciągu. Punkt miejscowości to nie adres działki.</p>
  <small>W rejestrze: {result.stored.label??"nieustalone"}{result.stored.accuracyKm!==null?" · ±"+result.stored.accuracyKm.toLocaleString("pl-PL")+" km":""} · {result.stored.points} punktów.</small>
  <small>Odczytano {result.coverage.readable}/{result.coverage.series} serii; {result.review.same} zgodnych sygnałów miejscowości, {result.review.other} innych, {result.review.candidate} kandydatur, {result.review.unresolved} nierozstrzygniętych.</small>
  {result.coverage.reasons.length>0&&<p role="status" className={s.notice}>{result.coverage.reasons.join(" ")}</p>}
  {result.evidence.length===0?<p>Nie znaleziono jawnego miejsca robót w dostępnych wyciągach; nie wnioskujemy z siedziby.</p>:<details className={s.scopeEvidence}><summary>Dowody miejsca robót ({result.coverage.shown}{result.coverage.found>result.coverage.shown?" z "+result.coverage.found:""})</summary>
   {(expanded?result.evidence:result.evidence.slice(0,6)).map(e=><article key={e.id} className={s.listItem}>
    <strong>{kinds[e.statementKind]} · {status[e.result.status]??"Do weryfikacji"}</strong>
    <small>{e.title} · v{e.version} · {e.page===null?"strona nieustalona":"strona "+e.page} · znak {e.offset+1}</small>
    <blockquote className={s.body}>{e.quote}</blockquote>
    <span>{e.result.label??"Miejsce nieustalone"}{e.result.accuracyKm!==null?" · ±"+e.result.accuracyKm.toLocaleString("pl-PL")+" km":""}</span>
    <small>{e.result.registry??e.result.reason}</small>
    <small>{comparisons[e.comparison]}</small>
    {e.result.points.length>0&&<ul>{e.result.points.map(p=><li key={p.simc}>{p.label} · ±{p.accuracyKm.toLocaleString("pl-PL")} km</li>)}</ul>}
    {e.result.unresolved.length>0&&<small>Niepełne miejsca: {e.result.unresolved.join(" · ")}</small>}
    <div className={s.actions}>{visible.has(e.documentId)?<button type="button" className={s.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>:<small>Wersja poza bieżącym zestawem.</small>}{e.sourceUrl?<a className={s.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>:<small>Wyciąg bez linku źródłowego.</small>}</div>
   </article>)}
   {result.evidence.length>6&&<button type="button" className={s.button} onClick={()=>setExpanded(v=>!v)}>{expanded?"Zwiń cytaty":"Pokaż pozostałe dowody"}</button>}
  </details>}
 </section>;
}
