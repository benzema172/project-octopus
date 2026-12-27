"use client";
import {useState} from "react";
import styles from "./TenderLoop.module.css";
import diffStyles from "./TenderIntelligence.module.css";
import {compareExcerpts,latestDocumentPairs} from "@/lib/tenders/document-diff";
type Revision=Parameters<typeof latestDocumentPairs>[0][number];
function safeLink(value:string|null|undefined){try{const u=new URL(value??"");return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}}
function Pair({prior,current}:{prior:Revision;current:Revision}){
 const result=compareExcerpts(prior.content_excerpt,current.content_excerpt);
 const a=safeLink(prior.source_url),b=safeLink(current.source_url);
 return <div className={diffStyles.diffPanel}>
  <p>Wersja {prior.version} → {current.version}</p>
  <div className={styles.actions}>{a&&<a href={a} className={styles.button} target="_blank" rel="noopener noreferrer">Źródło poprzednie ↗</a>}{b&&<a href={b} className={styles.button} target="_blank" rel="noopener noreferrer">Źródło aktualne ↗</a>}</div>
  {result.state==="same"?<p className={styles.notice}>Bez zmian w zapisanych wyciągach (nie oznacza niezmienionego całego dokumentu).</p>:result.state==="missing"?<p className={styles.notice}>Brakuje treści co najmniej jednej wersji. Otwórz dokumenty źródłowe.</p>:result.state==="large"?<p className={styles.notice}>Wyciągi przekraczają bezpieczny zakres porównania. Otwórz dokumenty źródłowe, zamiast otrzymywać obcięty wynik.</p>:<>
   <p className={styles.muted}>+{result.added} dodanych / −{result.removed} usuniętych fragmentów. Porównano wyłącznie zapisane wyciągi.</p>
   <div className={diffStyles.diffScroll} role="region" aria-label="Różnice w wyciągach" tabIndex={0}>{result.segments.map((seg,i)=><div key={i} data-kind={seg.kind}><span aria-hidden="true">{seg.kind==="added"?"+":seg.kind==="removed"?"−":" "}</span><span className={diffStyles.srOnly}>{seg.kind==="added"?"Dodano: ":seg.kind==="removed"?"Usunięto: ":"Bez zmian: "}</span><span>{seg.text}</span></div>)}</div>
  </>}
 </div>;
}
export default function TenderDocumentDiff({documents,selected,onSelected}:{documents:readonly Revision[];selected?:string|null;onSelected?:(id:string|null)=>void}){
 const pairs=latestDocumentPairs(documents),[localOpened,setLocalOpened]=useState<string|null>(null);
 const opened=onSelected?selected:localOpened,setOpened=onSelected??setLocalOpened;
 if(!pairs.length)return null;
 return <section className={styles.stack} aria-label="Porównaj zapisane wersje"><h3>Porównaj zapisane wersje</h3><p className={styles.muted}>Porównanie kolejnych wersji o identycznym tytule wśród pobranych rekordów. Nie zastępuje czytania całych załączników.</p>
 {pairs.map(({prior,current})=><div key={current.id} className={styles.listItem}><button id={"tender-document-diff-"+current.id} type="button" className={styles.button} aria-expanded={opened===current.id} onClick={()=>setOpened(opened===current.id?null:current.id)}>{current.title} · v{prior.version} → v{current.version}</button>{opened===current.id&&<Pair prior={prior} current={current}/>}</div>)}
 </section>;
}
