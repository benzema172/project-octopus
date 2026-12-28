"use client";
import {useEffect,useRef,useState} from "react";
import {SCOPE_AGENT_KINDS,SCOPE_ROLES,type ScopeAgentResult} from "@/lib/tenders/scope-agent-types";
import {INDUSTRY_CATALOG} from "@/lib/tenders/industries";
import {rankLocalAgentEvidence,type LocalAgentProgress} from "@/lib/tenders/local-agent-semantic";
import {rankLocalSparseAgentEvidence,compareModelRanks} from "@/lib/tenders/local-agent-sparse";
import TenderActivityMark from "./TenderActivityMark";
import base from "./TenderLoop.module.css";

export default function TenderScopeAgent({result,visibleDocumentIds,onDocument}:{result:ScopeAgentResult;visibleDocumentIds:readonly string[];onDocument:(id:string)=>void}){
 const [expanded,setExpanded]=useState(false);
 const initial=[...new Set(["works","boq","restriction","design_or_supply","mention"].flatMap(kind=>result.evidence.filter(e=>e.kind===kind).slice(0,2)))];
 const displayed=expanded?result.evidence:initial;
 const visible=new Set(visibleDocumentIds);
 const [ai,setAi]=useState<{progress?:LocalAgentProgress;result?:{scored:number;total:number;matches:{id:string;score:number}[]};error?:string}|null>(null);
 const aiController=useRef<AbortController|null>(null);
 const sparseController=useRef<AbortController|null>(null);
 const [sparse,setSparse]=useState<{progress?:LocalAgentProgress;result?:{scored:number;total:number;matches:{id:string;score:number}[]};error?:string}|null>(null);
 useEffect(()=>()=>{aiController.current?.abort();aiController.current=null;sparseController.current?.abort();sparseController.current=null;},[]);
 async function compareLocally(both=false){
   if(aiController.current||sparseController.current)return;
   setSparse(null);
   const ctrl=new AbortController();aiController.current=ctrl;
   try{
     const items=result.evidence.map((e,i)=>({id:String(i),text:e.quote}));
     const ranked=await rankLocalAgentEvidence(items,"Zakres zamówienia: rzeczywiste roboty budowlane i instalacyjne, montaż, przebudowa, roboty ziemne",ctrl.signal,progress=>{if(aiController.current===ctrl)setAi(old=>old?.progress?.phase===progress.phase&&Math.floor(old.progress.done*100/old.progress.total)===Math.floor(progress.done*100/progress.total)?old:{progress});});
     if(aiController.current!==ctrl)return;
     // Keep exact wording and source identity from the rule evidence, never from model text.
     setAi({result:{scored:ranked.scored,total:ranked.total,matches:ranked.rows.slice(0,5).map(r=>({id:result.evidence[Number(r.id)].id,score:r.score}))}});
     if(both){aiController.current=null;await secondModel(true);}
   }catch(e){if(aiController.current===ctrl)setAi({error:ctrl.signal.aborted?"Anulowano analizę lokalną.":e instanceof Error?e.message:"Model lokalny niedostępny."});}
   finally{if(aiController.current===ctrl)aiController.current=null;}
 }
 function cancel(){aiController.current?.abort();aiController.current=null;setAi({error:"Anulowano analizę lokalną."});}
 async function secondModel(fromFirst=false){
  if((!ai?.result&&!fromFirst)||aiController.current||sparseController.current)return;
  const ctrl=new AbortController();sparseController.current=ctrl;
  try{
   const items=result.evidence.map((e,i)=>({id:String(i),text:e.quote}));
   const ranked=await rankLocalSparseAgentEvidence(items,"Zakres zamówienia: rzeczywiste roboty budowlane i instalacyjne, montaż, przebudowa, roboty ziemne",ctrl.signal,p=>{if(sparseController.current===ctrl)setSparse(old=>old?.progress?.phase===p.phase&&Math.floor(old.progress.done*100/old.progress.total)===Math.floor(p.done*100/p.total)?old:{progress:p});});
   if(sparseController.current===ctrl)setSparse({result:{scored:ranked.scored,total:ranked.total,matches:ranked.rows.filter(r=>r.score>0).slice(0,5).map(r=>({id:result.evidence[Number(r.id)].id,score:r.score}))}});
  }catch(e){if(sparseController.current===ctrl)setSparse({error:ctrl.signal.aborted?"Anulowano drugie porównanie.":e instanceof Error?e.message:"Drugi model lokalny niedostępny."});}
  finally{if(sparseController.current===ctrl)sparseController.current=null;}
 }
 const cross=ai?.result&&sparse?.result?compareModelRanks(ai.result.matches,sparse.result.matches):null;


 return <section className={base.scopeAgent} aria-label="Agent zakresu z dokumentów">
  <div className={base.toolbar}><strong>Agent zakresu · lokalne reguły</strong><small>{result.coverage.partial?"Odczyt częściowy":"Zapisane wyciągi przejrzane"}</small></div>
  <p className={base.muted}>Przesłanki robót i pozycje obmiarowe, nie potwierdzony pełny zakres. Reguły nie zmieniają tytułu, etapu, ceny ani decyzji o udziale. Brak wyniku nie oznacza braku robót.</p>
  <small>Serie z tekstem: {result.coverage.readable}/{result.coverage.series} · wersje: {result.coverage.versionsRead}/{result.coverage.totalVersions??"?"} · {result.coverage.scannedQuotes} fragmentów · {result.coverage.found} rozpoznanych cytatów (liczby według branż mogą się nakładać).</small>
  {result.coverage.reasons.length>0&&<p role="status" className={base.notice}>{result.coverage.reasons.join(" ")}</p>}
  {result.signals.length===0?<p>Nie znaleziono przesłanek zakresu w odczytanych wyciągach.</p>:<ul className={base.scopeSignals}>
   {result.signals.map(s=><li key={s.industry}><strong>{s.label}</strong><span>{s.works} przesłanek robót · {s.boq} obmiarowych · {s.workSeries} serii źródeł</span>{(s.design_or_supply+s.restriction+s.mention)>0&&<small>Do sprawdzenia: {s.design_or_supply} projekt/dostawa, {s.restriction} kontekst/ograniczenie, {s.mention} wzmianka.</small>}{s.review&&<small className={base.scopeReviewSignal}>Sygnały robót i ograniczeń w tej branży: porównaj rzeczywisty zakres, nie zakładaj sprzeczności ani pominięcia.</small>}</li>)}
  </ul>}
  {result.evidence.length>0&&<details className={base.scopeEvidence}><summary>Dowody zakresu · {result.coverage.shown}{result.coverage.omitted>0?" z "+result.coverage.found:""}</summary>
    {displayed.map(e=><article key={e.id} className={base.listItem}>
       <strong>{SCOPE_AGENT_KINDS[e.kind]}</strong>
       <small>{SCOPE_ROLES[e.role]}{e.roleBasis==="header"?" (z nagłówka)":""} · {e.title} · v{e.version} · {e.page===null?"strona nieustalona":"strona "+e.page} · znak {e.offset+1}</small>
       <blockquote className={base.body}>{e.quote}</blockquote>
       <small>{e.industries.map(i=>INDUSTRY_CATALOG[i]).join(" · ")||"Branża do ustalenia"}</small>
       <div className={base.actions}>{visible.has(e.documentId)?<button type="button" className={base.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>:<small>Wersja poza bieżącym zestawem; sprawdź historię dokumentów.</small>}{e.sourceUrl?<a className={base.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>:<small>Wyciąg bez linku źródłowego.</small>}</div>
    </article>)}
    {result.evidence.length>initial.length&&<button type="button" className={base.button} onClick={()=>setExpanded(v=>!v)}>{expanded?"Zwiń cytaty":"Pokaż wszystkie dostępne cytaty ("+result.evidence.length+")"}</button>}
    {result.coverage.omitted>0&&<small>Lista ograniczona; nie oznacza kompletnego projektu.</small>}
  </details>}
  {result.evidence.length>0&&<div className={base.scopeSemanticCheck}>
   <small>Opcjonalne porównanie bezpłatnym modelem semantycznym w urządzeniu (model ok. 15 MB, bez wysyłania treści i bez zmiany zakresu).</small>
   {!ai?.progress&&<div className={base.actions}><button type="button" className={base.button} disabled={!!sparse?.progress} onClick={()=>void compareLocally()}>{ai?.result?"Porównaj ponownie lokalnym AI":"Sprawdź zakres lokalnym AI"}</button><button type="button" className={base.button} disabled={!!sparse?.progress} onClick={()=>void compareLocally(true)}>Sprawdź zakres dwoma modelami (49 MB)</button></div>}
   {ai?.progress&&<div role="status" className={base.actions}><TenderActivityMark label={ai.progress.phase==="loading"?"Przygotowanie modelu lokalnego":"Porównanie cytatów"} detail={ai.progress.phase==="loading"?Math.floor(ai.progress.done*100/Math.max(1,ai.progress.total))+"% modelu":ai.progress.done+"/"+ai.progress.total+" cytatów"} remaining={ai.progress.phase==="ranking"?ai.progress.total-ai.progress.done:undefined}/><button type="button" className={base.button} onClick={cancel}>Anuluj</button></div>}
   {ai?.error&&<small role="status">{ai.error}</small>}
   {ai?.result&&<div aria-label="Lokalne porównanie AI zakresu" className={base.stack}><small>Oceniono {ai.result.scored}/{ai.result.total} cytatów{ai.result.scored<ai.result.total?" · odczyt częściowy":""}. Podobieństwo nie jest pewnością wykonania robót; ograniczenia pozostają ograniczeniami.</small>
    {!sparse?.progress&&<button type="button" className={base.button} onClick={()=>void secondModel()}>{sparse?.result?"Porównaj ponownie drugim modelem":"Sprawdź drugim modelem lokalnym (34 MB)"}</button>}
    {sparse?.progress&&<div role="status" className={base.actions}><TenderActivityMark label={sparse.progress.phase==="loading"?"Przygotowanie Shimmer":"Drugie porównanie cytatów"} detail={sparse.progress.phase==="loading"?Math.floor(sparse.progress.done*100/Math.max(1,sparse.progress.total))+"% modelu":sparse.progress.done+"/"+sparse.progress.total+" cytatów"} remaining={sparse.progress.phase==="ranking"?sparse.progress.total-sparse.progress.done:undefined}/><button type="button" className={base.button} onClick={()=>{sparseController.current?.abort();sparseController.current=null;setSparse({error:"Anulowano drugie porównanie."});}}>Anuluj</button></div>}
    {sparse?.error&&<small role="status">{sparse.error} Pierwszy wynik pozostaje dostępny.</small>}
    {cross&&sparse?.result&&<small role="status"><strong>Shimmer-multilingual · {sparse.result.scored}/{sparse.result.total} porównanych.</strong> Wspólne wskazania: {cross.agreement} z {Math.min(cross.denseTop,cross.sparseTop)}. Pozycje są rankingiem, nie potwierdzeniem faktów; nawet dwa modele mogą błędnie wskazać zaprzeczenie. Sprawdź dokładny cytat i parametry.</small>}
    {ai.result.matches.map(m=>{const e=result.evidence.find(x=>x.id===m.id);if(!e)return null;return <article key={m.id} className={base.listItem}><strong>{SCOPE_AGENT_KINDS[e.kind]} · podobieństwo {m.score.toFixed(3)}{cross&&cross.items.find(x=>x.id===m.id)?.sparseRank?" · drugi model: pozycja "+cross.items.find(x=>x.id===m.id)?.sparseRank:""}</strong><blockquote className={base.body}>{e.quote}</blockquote><small>{e.title} · v{e.version} · znak {e.offset+1}</small>{visible.has(e.documentId)&&<button type="button" className={base.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>}{e.sourceUrl&&<a href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</article>;})}
    {cross&&cross.items.filter(x=>x.denseRank===null&&x.sparseRank!==null).map(m=>{const e=result.evidence.find(x=>x.id===m.id);if(!e)return null;return <article key={m.id} className={base.listItem}><strong>{SCOPE_AGENT_KINDS[e.kind]} · drugi model: pozycja {m.sparseRank}</strong><blockquote className={base.body}>{e.quote}</blockquote><small>{e.title} · v{e.version} · znak {e.offset+1}</small>{visible.has(e.documentId)&&<button type="button" className={base.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>}{e.sourceUrl&&<a href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</article>;})}
   </div>}
  </div>}
 </section>;
}
