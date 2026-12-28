"use client";
import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import {rankLocalSparseAgentEvidence,compareModelRanks} from "@/lib/tenders/local-agent-sparse";
import type {LocalAgentItem,LocalAgentProgress} from "@/lib/tenders/local-agent-semantic";
import type {SemanticRow} from "@/lib/tenders/local-semantic";
import TenderActivityMark from "./TenderActivityMark";
import styles from "./TenderLoop.module.css";

/** A second independent ranking on the same captured evidence; unmount when the
 * original result is invalidated. No network inference, mutations or auto-run. */
export default function TenderLocalCrossCheck({query,items,dense,limit,onStart,autoStart=false,filterRows,renderCandidate}:{query:string;items:readonly LocalAgentItem[];dense:readonly SemanticRow[];limit:number;onStart?:()=>void;autoStart?:boolean;filterRows?:(rows:readonly SemanticRow[])=>SemanticRow[];renderCandidate:(id:string)=>ReactNode}){
 const ctrlRef=useRef<AbortController|null>(null),autoStarted=useRef(false);
 const [state,setState]=useState<{progress?:LocalAgentProgress;result?:{rows:SemanticRow[];scored:number;total:number};error?:string}>({});
 useEffect(()=>()=>{ctrlRef.current?.abort();ctrlRef.current=null;},[]);
 const start=useCallback(async()=>{
  if(ctrlRef.current)return;
  const ctrl=new AbortController();ctrlRef.current=ctrl;
  try{
   onStart?.();
   const result=await rankLocalSparseAgentEvidence(items,query,ctrl.signal,p=>{if(ctrlRef.current===ctrl)setState(old=>old.progress?.phase===p.phase&&Math.floor(old.progress.done*100/old.progress.total)===Math.floor(p.done*100/p.total)?old:{progress:p});});
   if(ctrlRef.current===ctrl)setState({result});
  }catch(e){if(ctrlRef.current===ctrl)setState({error:e instanceof Error?e.message:"Drugi model lokalny niedostępny."});}
  finally{if(ctrlRef.current===ctrl)ctrlRef.current=null;}
 },[items,onStart,query]);
 useEffect(()=>{if(!autoStart||autoStarted.current||!items.length||!dense.length)return;const t=setTimeout(()=>{if(autoStarted.current)return;autoStarted.current=true;void start();},0);return()=>clearTimeout(t);},[autoStart,start,items.length,dense.length]);
 const cross=state.result?compareModelRanks(dense,filterRows?filterRows(state.result.rows):state.result.rows,limit):null;
 if(!items.length||!dense.length)return null;
 return <div className={styles.stack} aria-label="Niezależne porównanie Shimmer">
  {!state.progress&&<><small className={styles.muted}>Drugi model zwalnia pamięć pierwszego, ale zachowuje jego wynik.</small><button type="button" className={styles.button} onClick={()=>void start()}>{state.result?"Powtórz porównanie Shimmer":"Sprawdź drugim modelem lokalnym (34 MB)"}</button></>}
  {state.progress&&<div className={styles.actions}><TenderActivityMark label={state.progress.phase==="loading"?"Przygotowanie Shimmer":"Drugie porównanie"} detail={state.progress.phase==="loading"?Math.floor(state.progress.done*100/Math.max(1,state.progress.total))+"% modelu":state.progress.done+"/"+state.progress.total} remaining={state.progress.phase==="ranking"?state.progress.total-state.progress.done:undefined}/><button type="button" className={styles.button} onClick={()=>{ctrlRef.current?.abort();ctrlRef.current=null;setState({error:"Anulowano drugie porównanie."});}}>Anuluj</button></div>}
  {state.error&&<small role="status">{state.error} Pierwszy wynik pozostaje dostępny.</small>}
  {cross&&state.result&&<><small role="status"><strong>Shimmer-multilingual · {state.result.scored}/{state.result.total} rozpoznanych.</strong> Wspólne wskazania: {cross.agreement} z {Math.min(cross.denseTop,cross.sparseTop)}. Porównano miejsce w rankingu, nie wartości ocen. Zgodność nie potwierdza faktów, liczb ani zaprzeczeń.</small>
   <details className={styles.scopeEvidence}><summary>Porównaj kolejność i dodatkowe wskazania</summary>{cross.items.map(row=><div key={row.id} className={styles.listItem}><small>{row.denseRank===null?"Univo: poza pierwszą "+limit:"Univo: "+row.denseRank} · {row.sparseRank===null?"Shimmer: poza pierwszą "+limit:"Shimmer: "+row.sparseRank}</small>{renderCandidate(row.id)}</div>)}</details></>}
 </div>;
}
