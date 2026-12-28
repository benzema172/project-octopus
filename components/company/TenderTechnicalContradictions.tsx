"use client";
import {useMemo,useState} from "react";
import {analyzeTechnicalContradictions,TECHNICAL_DOCUMENT_LIMIT,TECHNICAL_ROW_LIMIT,type TechnicalRow} from "@/lib/tenders/technical-contradictions";
import type {ChatDocument} from "@/lib/tenders/document-chat";
import TenderProjectBoqAgent from "./TenderProjectBoqAgent";
import styles from "./TenderLoop.module.css";

const states={difference:"Różne wartości · do sprawdzenia",ambiguous:"Niejednoznaczne dane",agreement:"Zgodne wartości"};
function evidenceLabel(e:TechnicalRow["evidence"][number]){
 return `${e.title} · v${e.version} · ${e.page===undefined?"strona nieustalona":"str. "+e.page+" wg wyciągu"} · wiersz ${e.line}`;
}
function Row({row,onDocument}:{row:TechnicalRow;onDocument:(id:string)=>void}){
 const [draft,setDraft]=useState(false);
 const citations=row.evidence.slice(0,2);
 const question=`Prosimy o wyjaśnienie rozbieżności dotyczącej ${row.subject} (${row.parameter}). W zapisanych dokumentach występują różne wartości: ${citations.map(e=>`${e.value}${e.unit?" "+e.unit:""} (${evidenceLabel(e)}: „${e.quote}”)`).join("; ")}. Którą wartość należy przyjąć do wyceny i realizacji?`;
 return <article className={styles.documentSemanticCitation}>
  <div><strong>{row.subject} · {row.parameter}</strong><span style={{background:row.state==="agreement"?"#dcefe5":row.state==="difference"?"#fde6d4":"#fff2c9",color:"#332a26"}}>{states[row.state]}</span></div>
  {row.evidence.map(e=><div key={e.documentId+":"+e.offset} className={styles.stack}>
   <strong>{e.value}{e.unit?" "+e.unit:""}</strong><small>{evidenceLabel(e)} · znak {e.offset+1}</small>
   <blockquote>{e.quote}</blockquote>
   <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onDocument(e.documentId)}>Zapisany dokument</button>{e.sourceUrl&&<a className={styles.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div>
  </div>)}
  {row.evidenceCount>row.evidence.length&&<p className={styles.muted}>Pokazano {row.evidence.length} z {row.evidenceCount} odrębnych odczytów.</p>}
  {row.state==="difference"&&citations.length===2&&citations[0].documentId!==citations[1].documentId&&<><button type="button" className={styles.button} aria-expanded={draft} onClick={()=>setDraft(v=>!v)}>{draft?"Ukryj szkic":"Przygotuj szkic pytania"}</button>{draft&&<label className={styles.field}>Szkic do sprawdzenia i skopiowania (nic nie zapisano ani nie wysłano)<textarea readOnly value={question} rows={7}/></label>}</>}
 </article>;
}
export default function TenderTechnicalContradictions({documents,history,onDocument}:{documents:readonly ChatDocument[];history?:{total:number|null;partial:boolean};onDocument:(id:string)=>void}){
 const [opened,setOpened]=useState(false),[filter,setFilter]=useState<"review"|"all">("review");
 const result=useMemo(()=>opened?analyzeTechnicalContradictions(documents):null,[documents,opened]);
 return <section className={styles.documentSemanticPanel} aria-label="Macierz rozbieżności technicznych">
  <header className={styles.documentSemanticHeader}><div><h3>Macierz rozbieżności technicznych</h3><p>SWZ / projekt / STWiOR / przedmiar · porównanie zapisanych wyciągów.</p></div></header>
  <p className={styles.muted}>Rozpoznawane są jednoznaczne wiersze z identyfikatorem elementu, np. „Rurociąg A1 – DN 100” i „Płyta P1 | grubość: 20 cm”. Porównanie lokalne, bez AI i wysyłania treści. Nie rozstrzyga hierarchii dokumentów ani tego, czy element oznacza ten sam zakres robót.</p>
  <TenderProjectBoqAgent documents={documents} history={history} onDocument={onDocument}/>
  <button type="button" className={styles.button} aria-expanded={opened} onClick={()=>setOpened(v=>!v)}>{opened?"Zwiń macierz":"Porównaj zapisane wyciągi"}</button>
  {result&&<div className={styles.stack} aria-live="polite">
   <div className={styles.documentSemanticMetrics}><div><small>Różne wartości</small><strong>{result.differences}</strong></div><div><small>Niejednoznaczne</small><strong>{result.ambiguous}</strong></div><div><small>Zgodne</small><strong>{result.agreements}</strong></div></div>
   <p className={styles.muted}>Odczytane aktualne dokumenty: {result.readable}; rozpoznane odczyty: {result.extracted}; parametry tylko z jednego dokumentu: {result.singleSource}. Pominięto brak tekstu: {result.missing}, nieustalone lub wieloznaczne wersje: {result.ambiguousVersions}, powtórzone rekordy: {result.duplicate}, wyciągi na granicy limitu: {result.truncated}. Limit: {TECHNICAL_DOCUMENT_LIMIT} rekordów / {TECHNICAL_ROW_LIMIT} grup. {result.capped?"Zakres częściowy. ":""}Brak wykrytej rozbieżności nie oznacza zgodności całej dokumentacji. Wszystkie wskazania należy potwierdzić w oryginałach.</p>
   <label className={styles.field}>Widok<select value={filter} onChange={e=>setFilter(e.target.value==="all"?"all":"review")}><option value="review">Różnice i niejednoznaczne</option><option value="all">Wszystkie porównywalne parametry</option></select></label>
   {!result.rows.some(r=>filter==="all"||r.state!=="agreement")&&<p className={styles.notice}>Brak pozycji w tym widoku. Wymagania bez jednoznacznego identyfikatora, zakresy, tabele wielokolumnowe i brakujące strony wymagają ręcznego sprawdzenia.</p>}
   {result.rows.filter(r=>filter==="all"||r.state!=="agreement").map(r=><Row key={r.key} row={r} onDocument={onDocument}/>)}
  </div>}
 </section>;
}
