"use client";
import {useMemo,useState} from "react";
import {analyzeTechnicalParameters,TECHNICAL_PARAMETER_LIMIT,type ParameterRow} from "@/lib/tenders/technical-parameters";
import type {ChatDocument} from "@/lib/tenders/document-chat";
import styles from "./TenderLoop.module.css";

const states={single:"Odczyt z jednego dokumentu",agreement:"Zgodne w wyciągach",difference:"Różne wartości w wyciągach",review:"Wymaga weryfikacji"};
const color={single:"#e4edf9",agreement:"#dcefe5",difference:"#fde6d4",review:"#fff2c9"};
function Row({row,onDocument}:{row:ParameterRow;onDocument:(id:string)=>void}){
 return <details className={styles.documentSemanticCitation} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
  <summary style={{cursor:"pointer",overflowWrap:"anywhere"}}><strong>{row.subject} · {row.label}</strong><br/><small>{row.contextLabel} · {row.evidence.slice(0,3).map(e=>e.value).join(" / ")}{row.evidenceCount>3?" …":""}</small><br/><span style={{background:color[row.state],color:"#332a26",display:"inline-block",padding:"2px 6px",borderRadius:6,marginTop:4}}>{states[row.state]}</span></summary>
  {row.evidence.map((e,i)=><div key={e.documentId+":"+e.offset+":"+i} className={styles.stack}>
   <strong>{e.value}</strong>
   {e.canonical!==null&&<small>Odczyt znormalizowany: {typeof e.canonical==="number"?e.canonical.toLocaleString("pl-PL",{maximumFractionDigits:6}):e.canonical.toUpperCase()} {e.unit}</small>}
   {e.issue&&<p className={styles.notice}>{e.issue}</p>}
   <small>{e.title} · v{e.version} · {e.page===undefined?"strona nieustalona":"str. "+e.page+" wg wyciągu"} · wiersz {e.line} · znak {e.offset+1}</small>
   <blockquote style={{overflowWrap:"anywhere"}}>{e.quote}</blockquote>
   <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onDocument(e.documentId)}>Zapisany dokument</button>{e.sourceUrl&&<a className={styles.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div>
  </div>)}
  {row.evidenceCount>row.evidence.length&&<p className={styles.muted}>Pokazano {row.evidence.length} z {row.evidenceCount} odrębnych odczytów.</p>}
 </details>;
}
export default function TenderTechnicalParameters({documents,onDocument}:{documents:readonly ChatDocument[];onDocument:(id:string)=>void}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState(""),[context,setContext]=useState("all"),[state,setState]=useState("all");
 const result=useMemo(()=>open?analyzeTechnicalParameters(documents):null,[open,documents]);
 const rows=result?.rows.filter(r=>(context==="all"||r.context===context)&&(state==="all"||r.state===state)&&[r.subject,r.label,r.contextLabel,...r.evidence.map(e=>e.segment)].join(" ").toLocaleLowerCase("pl-PL").includes(query.trim().toLocaleLowerCase("pl-PL")))??[];
 return <section className={styles.documentSemanticPanel} aria-label="Słownik parametrów technicznych" style={{minWidth:0,maxWidth:"100%"}}>
  <header className={styles.documentSemanticHeader}><div><h3>Słownik parametrów technicznych</h3><p>Rury, armatura, pompy i elektryka · wartości z cytatami i jednostkami.</p></div></header>
  <p className={styles.muted}>Lokalny odczyt jednoznacznych wierszy zapisanych wyciągów, np. „Pompa P-1 – Q 2 l/s; H 15 m; P2 750 W”. PN to klasa nominalna, nie ciśnienie robocze. Nie wybiera automatycznie wyższej wartości, nie zmienia wyceny.</p>
  <button type="button" className={styles.button} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Zwiń słownik":"Odczytaj parametry"}</button>
  {result&&<div className={styles.stack} aria-live="polite">
   <div className={styles.documentSemanticMetrics}><div><small>Aktualne wyciągi</small><strong>{result.readable}</strong></div><div><small>Odczyty</small><strong>{result.extracted}</strong></div><div><small>Grupy parametrów</small><strong>{result.rowCount}</strong></div></div>
   <p className={styles.muted}>Brak tekstu: {result.missing}; niejednoznaczne wersje: {result.ambiguousVersions}; powtórzone rekordy: {result.duplicate}; wyciągi na granicy limitu: {result.truncated}; pominięte nieczytelne fragmenty: {result.unreadable}. {result.capped?"Zakres częściowy: przekroczono limit dokumentów lub grup. ":""}Maksymalnie {TECHNICAL_PARAMETER_LIMIT} grup, 60 dokumentów i 16 000 znaków na wyciąg. Zgodność dotyczy tylko rozpoznanych zapisów i identyfikatorów; tabele, rysunki i nieobsługiwane zapisy wymagają kontroli w oryginale.</p>
   <label className={styles.field}>Szukaj parametru lub elementu<input value={query} onChange={e=>setQuery(e.target.value.slice(0,100))} placeholder="np. DN 100, P-1, przepływ"/></label>
   <label className={styles.field}>Branża / grupa<select value={context} onChange={e=>setContext(e.target.value)}><option value="all">Wszystkie</option><option value="pipe">Rury i kształtki</option><option value="pump">Pompy</option><option value="valve">Armatura</option><option value="electrical">Elektryka</option></select></label>
   <label className={styles.field}>Stan<select value={state} onChange={e=>setState(e.target.value)}><option value="all">Wszystkie</option>{Object.entries(states).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
   {!rows.length&&<p className={styles.notice}>Brak rozpoznanych parametrów w tym widoku. Nie oznacza braku wymagań.</p>}
   {rows.map(r=><Row key={r.key} row={r} onDocument={onDocument}/>)}
  </div>}
 </section>;
}
