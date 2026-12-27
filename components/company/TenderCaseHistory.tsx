'use client';
import {useContext,useEffect,useState,type ReactNode} from 'react';
import {DraftExitContext} from "./tender-draft-context";
import styles from './TenderLoop.module.css';
export type HistoryInfo={read:number;total:number|null;partial:boolean};
export type HistoryKind='documents'|'questions'|'events';
export type HistoryPage<T>={kind:HistoryKind;page:number;size:number;total:number;rows:T[];hasMore:boolean;capped:boolean};
const labels={documents:'Wszystkie wersje dokumentów',questions:'Wszystkie pytania',events:'Pełna historia zdarzeń'};
export default function TenderCaseHistory<T extends {id:string}>({workspaceId,tenderId,kind,info,refreshKey,render}:{workspaceId:string;tenderId:string;kind:HistoryKind;info?:HistoryInfo;refreshKey:string;render:(row:T)=>ReactNode}){
 const canLeave=useContext(DraftExitContext);
 const [open,setOpen]=useState(false),[page,setPage]=useState(0),[attempt,setAttempt]=useState(0),[read,setRead]=useState<{key:string;data:HistoryPage<T>}|null>(null),[error,setError]=useState<{key:string;message:string}|null>(null);
 const key=[workspaceId,tenderId,kind,page,refreshKey,attempt].join(':');
 useEffect(()=>{if(!open)return;const controller=new AbortController();const q=new URLSearchParams({workspaceId,tenderId,format:'detail-history',kind,page:String(page)});fetch('/api/company/tenders?'+q,{signal:controller.signal,cache:'no-store'}).then(async r=>{const x=await r.json();if(!r.ok||x.kind!==kind||x.page!==page||!Array.isArray(x.rows)||!Number.isSafeInteger(x.total)||x.total<0||x.rows.length>30||new Set(x.rows.map((v:T)=>v.id)).size!==x.rows.length)throw Error(x.error??'Nie udało się potwierdzić strony.');if(!controller.signal.aborted){setRead({key,data:x});setError(null);}}).catch(e=>{if(!controller.signal.aborted)setError({key,message:e.message});});return()=>controller.abort();},[open,workspaceId,tenderId,kind,page,key]);
 const current=read?.key===key?read.data:null,problem=error?.key===key?error.message:null;
 return <details className={styles.auditGroup} onToggle={e=>{if(e.target===e.currentTarget)setOpen(e.currentTarget.open)}}><summary>{labels[kind]}{info?` · ${info.read}/${info.total??'?'}`:''}</summary>{info?.partial&&<p role="status" className={styles.notice}>Widok roboczy nie obejmuje wszystkich zapisów. Poniżej pełna historia stronicowana; wyniki analiz na wycinku nie są kompletne.</p>}{(open||read!==null)&&<div className={styles.stack}>
 {problem?<p role="alert" className={styles.notice}>{problem} <button type="button" className={styles.button} onClick={()=>setAttempt(n=>n+1)}>Ponów</button></p>:!current?<p role="status">Wczytuję stronę historii…</p>:<><p className={styles.muted}>Zapisów: {current.total} · strona {page+1} · {current.rows.length} pozycji. Nowe zapisy mogą zmienić kolejność między odczytami.</p>{current.rows.map(row=><article className={styles.listItem} key={row.id}>{render(row)}</article>)}{current.rows.length===0&&<p>Brak zapisów na tej stronie.</p>}<div className={styles.actions}><button type="button" className={styles.button} disabled={page===0} onClick={()=>{if(canLeave())setPage(n=>n-1)}}>← Poprzednia</button><button type="button" className={styles.button} disabled={!current.hasMore||current.capped} onClick={()=>{if(canLeave())setPage(n=>n+1)}}>Następna →</button><button type="button" className={styles.button} onClick={()=>{if(canLeave()){setPage(0);setAttempt(n=>n+1)}}}>Odśwież</button></div>{current.capped&&<p className={styles.notice}>Przekroczono limit historii (9 030 pozycji). Dalszy zakres nie został odczytany.</p>}</>}
 </div>}</details>;
}
