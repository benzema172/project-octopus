"use client";
import {useEffect,useState} from "react";
import styles from "./TenderLoop.module.css";
import board from "./TenderKanban.module.css";
import {PHASES,PHASE_PARTICIPATION,LOCATION_LABELS,type Phase} from "./tender-loop-view";
import {DEADLINE_FILTERS,readCursor,type PageCursor} from "./tender-paged-index";
import {KANBAN_DEFAULTS,KANBAN_PHASES,kanbanColumns,kanbanQuery,validateKanbanPage,type KanbanFilters,type KanbanPage,type KanbanRow} from "./tender-kanban";
import {parseKanbanViewMemory,readViewMemory,saveViewMemory,viewMemoryKey} from "./tender-view-memory";
import TenderQuickDecisions,{type QuickDecisionProps} from "./TenderQuickDecisions";
import type {QuickDecisionCase,QuickDecisionState,QuickTarget} from "./tender-quick-decision";
import {deadlineInfo} from "@/lib/tenders/offer-review";

type Props={workspaceId:string;userId:string;refreshToken:number;active:boolean;now:number;onSelect:(id:string)=>void;canWrite:boolean;canApprove:boolean;busy:boolean;quickDecision:QuickDecisionState|null;onQuickChange:(row:QuickDecisionCase,target:QuickTarget)=>void;onQuickRefresh:()=>void};
const dateFormat=new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
function Card({row,now,onSelect,quick}:{row:KanbanRow;now:number;onSelect:(id:string)=>void;quick:Omit<QuickDecisionProps,"row"|"onOpen">}){
 const due=deadlineInfo(row.offer_deadline,now),at=row.offer_deadline?Date.parse(row.offer_deadline):NaN;
 const location=row.location_bucket&&Object.hasOwn(LOCATION_LABELS,row.location_bucket)?LOCATION_LABELS[row.location_bucket as keyof typeof LOCATION_LABELS]:"Nieustalony zasięg";
 return <article className={board.card}><button type="button" className={board.cardTitle} onClick={()=>onSelect(row.id)}>{row.title}</button><small>{row.reference||"Brak numeru"}{row.source?" · "+row.source.toUpperCase():""}</small>{row.buyer&&<small>{row.buyer}</small>}
 <div className={board.location}><strong>{row.work_location||"Nieustalone miejsce robót"}</strong><small>{location}</small></div>
 <div className={board.deadline}><span className={styles.deadline} data-state={due.state}>{due.label}</span><small>{Number.isFinite(at)?dateFormat.format(at):"Termin nieustalony"}</small></div>
 <small className={board.participation}>{PHASE_PARTICIPATION[row.status]}</small><TenderQuickDecisions {...quick} row={row} onOpen={onSelect}/></article>;
}
export default function TenderKanban({workspaceId,userId,refreshToken,active,now,onSelect,canWrite,canApprove,busy,quickDecision,onQuickChange,onQuickRefresh}:Props){
 const [filters,setFilters]=useState<KanbanFilters>(KANBAN_DEFAULTS),[draft,setDraft]=useState(""),[paging,setPaging]=useState<PageCursor|null>(null),[generation,setGeneration]=useState(0);
 const [read,setRead]=useState<{key:string;data:KanbanPage}|null>(null),[failure,setFailure]=useState<{key:string;message:string}|null>(null);
 const [anchor,setAnchor]=useState<{key:string;at:string}|null>(null);
 const memoryKey=viewMemoryKey("kanban",workspaceId,userId),[restoredKey,setRestoredKey]=useState<string|null>(null),ready=restoredKey===memoryKey;
 useEffect(()=>{if(ready)return;function restore(){const saved=readViewMemory(memoryKey,parseKanbanViewMemory)??KANBAN_DEFAULTS;setFilters(saved);setDraft(saved.q);setPaging(null);setAnchor(null);setRestoredKey(memoryKey);}restore();},[memoryKey,ready]);
 useEffect(()=>{if(ready)saveViewMemory(memoryKey,filters,parseKanbanViewMemory);},[ready,memoryKey,filters]);

 const criteria=kanbanQuery(filters),pagingKey=workspaceId+":"+refreshToken+":"+generation+":"+criteria,state=readCursor(paging,pagingKey,now);
 const query=kanbanQuery(filters,state.cursor),key=pagingKey+":"+query;
 const expected=state.cursor&&anchor?.key===pagingKey?anchor.at:null;
 const current=read?.key===key?read.data:null,problem=failure?.key===key?failure.message:null;
 useEffect(()=>{
  if(!active||!ready)return;
  const controller=new AbortController();
  fetch("/api/company/tenders?workspaceId="+encodeURIComponent(workspaceId)+"&"+query,{cache:"no-store",signal:controller.signal})
   .then(async r=>{const b=await r.json();if(!r.ok)throw Error(r.status===401?"Zaloguj się ponownie.":r.status===403?"Brak dostępu do portfela.":b?.error??"Błąd odczytu portfela.");return validateKanbanPage(b,filters,expected);})
   .then(data=>{if(!controller.signal.aborted){setRead({key,data});setFailure(null);}})
   .catch(e=>{if(!controller.signal.aborted){setRead(null);setFailure({key,message:e instanceof Error?e.message:"Błąd odczytu portfela."});}});
  return()=>controller.abort();
 },[active,ready,workspaceId,query,key,filters,expected]);
 function change(patch:Partial<KanbanFilters>){setPaging(null);setAnchor(null);setFilters(old=>({...old,...patch}));}
 function refresh(){setPaging(null);setAnchor(null);setGeneration(n=>n+1);}
 function next(){if(current?.index.nextCursor){setAnchor({key:pagingKey,at:current.index.asOf});setPaging({key:pagingKey,cursors:[...state.cursors,current.index.nextCursor],startedAt:Date.parse(current.index.asOf)});}}
 function previous(){setPaging(state.cursors.length>1?{key:pagingKey,cursors:state.cursors.slice(0,-1),startedAt:paging?.startedAt??now}:null);}
 const columns=current?kanbanColumns(current,filters.phase,now):[];
 return <section className={styles.panel+" "+board.panel} aria-label="Kanban portfela ofert">
 <div className={board.head}><div><h2>Portfel ofert · Kanban</h2><p>Wszystkie zapisane postępowania firmy, niezależnie od promienia mapy, terminu i osobistych wykluczeń. Szybkie decyzje są dostępne przy kartach. Drugi etap wymaga analizy formalnej w karcie.</p></div><button type="button" className={styles.button} onClick={refresh}>Odśwież tablicę</button></div>
 <div className={board.filters}>
 <form className={board.search} onSubmit={e=>{e.preventDefault();change({q:draft.trim()});}}><label className={styles.field}>Szukaj w rejestrze<input type="search" maxLength={100} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Nazwa, numer, miejsce…"/></label><button type="submit" className={styles.primary}>Szukaj</button></form>
 <label className={styles.field}>Etap<select value={filters.phase} onChange={e=>change({phase:e.target.value as KanbanFilters["phase"]})}><option value="all">Wszystkie etapy</option>{KANBAN_PHASES.map(k=><option key={k} value={k}>{PHASES[k]}</option>)}</select></label>
 <label className={styles.field}>Termin ofert<select value={filters.deadline} onChange={e=>change({deadline:e.target.value as KanbanFilters["deadline"]})}>{Object.entries(DEADLINE_FILTERS).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
 <label className={styles.field}>Miejsce robót<select value={filters.location} onChange={e=>change({location:e.target.value as KanbanFilters["location"]})}>{Object.entries(LOCATION_LABELS).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
 <button type="button" className={styles.button} onClick={()=>{setDraft("");change(KANBAN_DEFAULTS);}}>Wyczyść filtry</button>
 </div>
 {problem?<div role="alert" className={styles.notice}>{problem} <button type="button" className={styles.button} onClick={refresh}>Od pierwszej strony</button></div>:!current?<p role="status">Wczytuję aktualne sprawy i liczniki…</p>:<>
 {draft.trim()!==filters.q&&<small>Nowe wyszukiwanie nie zostało jeszcze zastosowane. Naciśnij „Szukaj”.</small>}
 <div className={board.overview}><strong>{current.counts.total} w wybranym zbiorze / {current.counts.workspaceTotal} w portfelu</strong><small>Strona {state.page} · {current.tenders.length} kart · stan listy od {dateFormat.format(new Date(current.index.asOf))}. {filters.q?"Szukana fraza: "+filters.q+". ":""}Liczniki z całego zakresu, nie z widocznej strony. Dane mogą zmieniać się między odczytami.</small></div>
 <div className={board.stageFilter} aria-label="Szybki filtr etapów"><button type="button" className={styles.button} aria-pressed={filters.phase==="all"} onClick={()=>change({phase:"all"})}>Wszystkie</button>{KANBAN_PHASES.map(k=><button type="button" className={board.stage} key={k} data-phase={k} aria-pressed={filters.phase===k} onClick={()=>change({phase:k as Phase})}>{PHASES[k]} <b>{current.counts.phaseCounts[k]??0}</b></button>)}</div>
 {filters.phase==="all"&&<small>Przesuń tablicę w poziomie albo wybierz etap, aby zobaczyć jego pełną listę stron.</small>}
 <div className={board.columns} data-single={filters.phase!=="all"} tabIndex={0} role="region" aria-label="Kolumny etapów portfela">{columns.map(col=><section className={board.column} data-phase={col.phase} key={col.phase}><header className={board.columnHead}><h3>{col.label}</h3><span>{col.rows.length} / {col.total}</span></header>
 {col.rows.length?col.rows.map(r=><Card key={r.id} row={r} now={now} onSelect={onSelect} quick={{canWrite,canApprove,busy,decision:quickDecision,onChange:onQuickChange,onRefresh:onQuickRefresh}}/>):<p className={board.empty}>{col.total?"Brak na tej stronie. Wybierz etap lub kolejną stronę.":"Brak spraw w tym etapie dla wybranych filtrów."}</p>}{col.rows.length<col.total&&filters.phase==="all"&&<button type="button" className={styles.button} onClick={()=>change({phase:col.phase})}>Pokaż etap ({col.total})</button>}</section>)}</div>
 <div className={board.page}><button type="button" className={styles.button} disabled={state.page===1} onClick={previous}>← Poprzednia</button><span>Strona {state.page}{current.index.hasMore?" · są kolejne sprawy":" · koniec zakresu"}</span><button type="button" className={styles.button} disabled={!current.index.hasMore} onClick={next}>Następna →</button></div>
 </>}
 </section>;
}
