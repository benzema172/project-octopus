"use client";
import {useEffect,useRef,useState} from "react";
import {guardedProjectAiPassages,type DrawingCostRow} from "@/lib/tenders/drawing-estimate-links";
import type {LocalDocumentSelection,LocalDocumentPassage} from "@/lib/tenders/local-document-semantic";
import {rankLocalAgentEvidence,type LocalAgentProgress} from "@/lib/tenders/local-agent-semantic";
import type {SemanticRow} from "@/lib/tenders/local-semantic";
import TenderLocalCrossCheck from "./TenderLocalCrossCheck";
import TenderActivityMark from "./TenderActivityMark";
import s from "./TenderLoop.module.css";

type Selection=ReturnType<typeof guardedProjectAiPassages>;
export default function TenderProjectAiEvidence({row,documents,onSource}:{row:DrawingCostRow;documents:LocalDocumentSelection;onSource:(passage:LocalDocumentPassage)=>void}){
 const ctrl=useRef<AbortController|null>(null);
 const [state,setState]=useState<{progress?:LocalAgentProgress;result?:{selection:Selection;rows:SemanticRow[]};error?:string}>({});
 useEffect(()=>()=>{ctrl.current?.abort();ctrl.current=null;},[]);
 const query=row.label+" · jednostka "+row.unit;
 async function search(){
  if(ctrl.current)return;
  const selection=guardedProjectAiPassages(row,documents.passages);
  if(!selection.passages.length){setState({result:{selection,rows:[]}});return;}
  const c=new AbortController();ctrl.current=c;
  try{const r=await rankLocalAgentEvidence(selection.passages.map(p=>({id:p.id,text:p.quote})),query,c.signal,p=>{if(ctrl.current===c)setState(old=>old.progress?.phase===p.phase&&Math.floor(old.progress.done*100/Math.max(1,old.progress.total))===Math.floor(p.done*100/Math.max(1,p.total))?old:{progress:p});});if(ctrl.current===c)setState({result:{selection,rows:r.rows}});}
  catch(e){if(ctrl.current===c)setState({error:e instanceof Error?e.message:"Model lokalny niedostępny."});}
  finally{if(ctrl.current===c)ctrl.current=null;}
 }
 function show(p:LocalDocumentPassage){return <><strong>{p.title} · v{p.version}</strong><blockquote>{p.quote}</blockquote><small>{p.pageLabel===undefined?"Strona nieustalona":"S. "+p.pageLabel+" wg wyciągu"} · znak {p.offset+1} · kandydat, nie potwierdzone powiązanie</small><div className={s.actions}><button type="button" className={s.button} onClick={()=>onSource(p)}>Otwórz cytat · kandydat</button>{p.sourceUrl&&<a href={p.sourceUrl} className={s.button} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div></>;}
 if(!documents.passages.length||row.quantity<0||!row.label.trim())return null;
 return <div className={s.stack} aria-label="AI powiązania projektu i pozycji">
  <small>Opcjonalne wyszukiwanie znaczeniowe dwóch modeli. Przed AI wymagamy wspólnego materiału lub konkretnego terminu branżowego; odrzucamy jawne sprzeczności jednostki, parametrów i zakresu. Wynik to tylko kandydat do sprawdzenia, bez zmiany cen, ilości lub zatwierdzenia relacji.</small>
  {!state.progress&&!state.result&&<button type="button" className={s.button} onClick={()=>void search()}>Znajdź powiązane cytaty dwoma modelami (49 MB)</button>}
  {state.progress&&<div className={s.actions}><TenderActivityMark label={state.progress.phase==="loading"?"Przygotowanie Univo":"Porównanie projektu"} detail={state.progress.phase==="loading"?Math.floor(state.progress.done*100/Math.max(1,state.progress.total))+"%":state.progress.done+"/"+state.progress.total} remaining={state.progress.phase==="ranking"?state.progress.total-state.progress.done:undefined}/><button type="button" className={s.button} onClick={()=>{ctrl.current?.abort();ctrl.current=null;setState({error:"Anulowano analizę."});}}>Anuluj</button></div>}
  {state.error&&<small role="status">{state.error}</small>}
  {state.result&&<><small role="status">Przejrzano {state.result.selection.checked} zapisanych fragmentów. Odrzucono {state.result.selection.excluded}, dopuszczono {state.result.selection.eligible}; Univo rozpoznał {state.result.rows.length}/{state.result.selection.passages.length}. {state.result.selection.partial?"Porównanie ograniczone do 100 fragmentów.":""} Brak wyniku nie wyklucza robót.</small>{state.result.selection.eligible===0&&<small>Brak fragmentów ze zgodnym materiałem lub konkretnym terminem. Uzupełnij dokumentację zamiast dopasowywać obcy zakres.</small>}
    {!!state.result.rows.length&&<details className={s.scopeEvidence}><summary>Pierwsze wskazania Univo</summary>{state.result.rows.slice(0,5).map(r=>{const p=state.result!.selection.passages.find(p=>p.id===r.id);return p?<div className={s.listItem} key={p.id}>{show(p)}</div>:null;})}</details>}
    <TenderLocalCrossCheck autoStart query={query} items={state.result.selection.passages.map(p=>({id:p.id,text:p.quote}))} dense={state.result.rows} limit={5} renderCandidate={id=>{const p=state.result?.selection.passages.find(p=>p.id===id);return p?show(p):null;}}/>
  </>}
 </div>;
}
