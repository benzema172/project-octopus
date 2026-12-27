"use client";
import {useState,useMemo} from "react";
import TenderRenderPager from "./TenderRenderPager";
import {DOCUMENT_PAGE_SIZE,renderPage,exactItemPage} from "@/lib/tenders/render-window";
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
export default function TenderDocumentDiff({documents,selected,onSelected,focusSequence=0}:{documents:readonly Revision[];selected?:string|null;focusSequence?:number;onSelected?:(id:string|null)=>void}){
 const pairs=useMemo(()=>latestDocumentPairs(documents),[documents]),[localOpened,setLocalOpened]=useState<string|null>(null);
 const [page,setPage]=useState<{index:number;selected:string|null|undefined;sequence:number}|null>(null);
 const opened=onSelected?selected:localOpened,setOpened=onSelected??setLocalOpened;
 const indexed=useMemo(()=>pairs.map(pair=>({...pair,id:pair.current.id})),[pairs]);
 const targetPage=opened&&(page?.selected!==opened||page?.sequence!==focusSequence)?exactItemPage(indexed,opened,DOCUMENT_PAGE_SIZE):null;
 const rendered=useMemo(()=>renderPage(indexed,targetPage??page?.index??0,DOCUMENT_PAGE_SIZE),[indexed,targetPage,page]);
 if(!pairs.length)return null;
 return <section className={styles.stack} aria-label="Porównaj zapisane wersje"><h3>Porównaj zapisane wersje</h3><p className={styles.muted}>Porównanie kolejnych wersji o identycznym tytule wśród pobranych rekordów. Nie zastępuje czytania całych załączników.</p>
 <TenderRenderPager label="Strony porównań dokumentów" {...rendered} size={DOCUMENT_PAGE_SIZE} onPage={index=>setPage({index,selected:opened,sequence:focusSequence})}/>{rendered.items.map(({prior,current})=><div key={current.id} className={styles.listItem}><button id={"tender-document-diff-"+current.id} type="button" className={styles.button} aria-expanded={opened===current.id} onClick={()=>{const next=opened===current.id?null:current.id;setPage({index:rendered.page,selected:next,sequence:focusSequence});setOpened(next);}}>{current.title} · v{prior.version} → v{current.version}</button>{opened===current.id&&<Pair prior={prior} current={current}/>}</div>)}
 </section>;
}
