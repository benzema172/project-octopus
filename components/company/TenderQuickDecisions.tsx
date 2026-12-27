"use client";
import type {ReactNode} from "react";
import {PHASES} from "./tender-loop-view";
import {hasQuickCaseVersion,quickDecisionActions,type QuickDecisionCase,type QuickDecisionState,type QuickTarget} from "./tender-quick-decision";
import TenderActivityMark from "./TenderActivityMark";
import styles from "./TenderLoop.module.css";
export type QuickDecisionProps={row:QuickDecisionCase;canWrite:boolean;canApprove:boolean;busy:boolean;decision:QuickDecisionState|null;onChange:(row:QuickDecisionCase,target:QuickTarget)=>void;onOpen:(id:string)=>void;onRefresh:()=>void;children?:ReactNode};
export default function TenderQuickDecisions({row,canWrite,canApprove,busy,decision,onChange,onOpen,onRefresh,children}:QuickDecisionProps){
 const active=decision?.id===row.id?decision:null,actions=quickDecisionActions(row,canWrite),waitForRefresh=!!active&&active.version===row.updated_at&&(active.state==="complete"||active.state==="failed");
 return <div className={styles.quickActions} aria-label={`Szybkie decyzje: ${row.title}`}>
  {actions.map(a=><button type="button" className={a.primary?styles.primary:styles.button} key={a.target} disabled={busy||waitForRefresh} title={a.target==="formal"?"Zapisuje pierwszy etap bez otwierania karty; dalsza analiza formalna pozostaje oddzielna":undefined} onClick={()=>onChange(row,a.target)}>{a.label}</button>)}
  {canWrite&&canApprove&&row.status==="formal"&&<button type="button" className={styles.primary} disabled={busy} onClick={()=>onOpen(row.id)}>Sprawdź i Bierz 2</button>}
  <button type="button" className={styles.button} onClick={()=>onOpen(row.id)}>Otwórz kartę</button>{children}
  {active?.state==="working"&&<TenderActivityMark label="Zapisywanie decyzji" detail={row.title+" · "+PHASES[active.target]}/>}
  {active?.state==="failed"&&<span className={styles.quickFeedback} role="status">Nie potwierdzono zapisu. <button type="button" className={styles.button} onClick={onRefresh}>Odśwież dane</button></span>}
  {active?.state==="complete"&&row.status===active.target&&<small className={styles.quickFeedback} role="status">Zapisano: {PHASES[active.target]}</small>}{active?.state==="complete"&&waitForRefresh&&row.status!==active.target&&<span className={styles.quickFeedback} role="status">Zapis potwierdzony; widok wymaga odświeżenia. <button type="button" className={styles.button} onClick={onRefresh}>Odśwież dane</button></span>}
  {canWrite&&!hasQuickCaseVersion(row)&&["new","observed","formal"].includes(row.status)&&<small className={styles.quickFeedback}>Odśwież kartę przed zmianą etapu (brak wersji).</small>}
 </div>;
}
