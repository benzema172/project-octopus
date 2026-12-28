"use client";
import {useState} from "react";
import type {TenderAmountAgentResult,AmountKind} from "@/lib/tenders/value-agent-types";
import {VALUE_KIND_LABELS,valueBasisLabel} from "@/lib/tenders/value";
import s from "./TenderLoop.module.css";

const labels:Record<AmountKind,string>={estimate:"Szacunkowa wartość",order_value:"Wartość zamówienia",buyer_budget:"Budżet zamawiającego",plan:"Wartość planowana",offer:"Cena oferty (nie wartość zamówienia)",award:"Wynik / wybrana oferta",wadium:"Wadium",contract:"Wartość umowy",threshold:"Próg / referencje"};
const scopes={whole_explicit:"Wskazana całość",lot:"Część / pakiet — nie całość",unqualified:"Zakres nie został jawnie określony"};
const comparisons={matches:"Zgodna z odpowiednim polem karty",differs:"Różna kwota tego samego rodzaju — sprawdź źródło",unrecorded:"Kandydat, brak takiej wartości w karcie",not_comparable:"Nieporównywalna z zapisaną wartością"};
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
export default function TenderValueAgent({result,visibleDocumentIds,onDocument}:{result:TenderAmountAgentResult;visibleDocumentIds:readonly string[];onDocument:(id:string)=>void}){
 const [expanded,setExpanded]=useState(false),visible=new Set(visibleDocumentIds),actual=result.stored.actual,plan=result.stored.plan;
 return <section className={s.scopeAgent} aria-label="Agent wartości i budżetu">
  <div className={s.toolbar}><strong>Agent wartości i budżetu</strong><small>{result.coverage.partial?"Odczyt częściowy":"Zapisane wyciągi przejrzane"}</small></div>
  <small>{actual?"W karcie: "+money.format(actual.amount)+" "+valueBasisLabel(actual.basis)+" · "+(VALUE_KIND_LABELS[actual.kind as keyof typeof VALUE_KIND_LABELS]??actual.kind):"Wartość zamówienia: nieustalona."}{actual?.source&&<> <a className={s.button} href={actual.source} target="_blank" rel="noopener noreferrer">Źródło ↗</a></>}</small>
  {plan&&<small>Plan: {money.format(plan.amount)} netto · pozycje {plan.positions.join(", ")||"nieustalone"}; nie jest budżetem.{plan.source&&<> <a className={s.button} href={plan.source} target="_blank" rel="noopener noreferrer">Źródło planu ↗</a></>}</small>}
  <small>{result.review.matches} zgodnych · {result.review.different} innych · {result.review.basisUnknown} bez netto/brutto · {result.review.lots} części · {result.review.other} innych kwot.</small>
  <p className={s.muted}>Rozróżniamy wartości zamówienia, plany, budżety, oferty i wadium. Nie sumujemy części ani nie przeliczamy nieznanego VAT.</p>
  {result.conflicts.length>0&&<p role="status" className={s.notice}>Różne kwoty w aktualnych źródłach: {result.conflicts.map(c=>labels[c.kind]+" "+valueBasisLabel(c.basis)).join(", ")}. Wymaga sprawdzenia.</p>}
  {result.coverage.reasons.length>0&&<p role="status" className={s.notice}>{result.coverage.reasons.join(" ")}</p>}
  {result.evidence.length===0?<small>Brak jednoznacznego zapisu kwoty w dostępnych wyciągach.</small>:<details className={s.scopeEvidence}><summary>Dowody kwot ({result.coverage.shown}{result.coverage.found>result.coverage.shown?" z "+result.coverage.found:""})</summary>
   {(expanded?result.evidence:result.evidence.slice(0,6)).map(e=><article key={e.id} className={s.listItem}>
    <strong>{labels[e.kind]} · {money.format(e.amount)} {valueBasisLabel(e.basis)??"· netto/brutto nieustalone"}</strong>
    <small>{scopes[e.scope]}{e.position?" · pozycja planu "+e.position:""}</small>
    <small>{e.title} · v{e.version} · {e.page===null?"strona nieustalona":"strona "+e.page} · znak {e.offset+1}</small>
    <blockquote className={s.body}>{e.quote}</blockquote>
    <small>{comparisons[e.comparison]}</small>
    <div className={s.actions}>{visible.has(e.documentId)?<button type="button" className={s.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>:<small>Wersja poza bieżącym zestawem.</small>}{e.sourceUrl?<a className={s.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>:<small>Wyciąg bez linku źródłowego.</small>}</div>
   </article>)}
   {result.evidence.length>6&&<button type="button" className={s.button} onClick={()=>setExpanded(v=>!v)}>{expanded?"Zwiń cytaty":"Pokaż pozostałe dowody"}</button>}
  </details>}
 </section>;
}
