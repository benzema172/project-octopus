"use client";
import {useEffect,useMemo,useState} from "react";
import {analyzeTradeDependencies,INTERFACE_CATEGORIES,INTERFACE_LIMIT,type InterfaceEvidence} from "@/lib/tenders/trade-dependencies";
import {drawingEstimateIndex,type DrawingEstimateIndex} from "@/lib/tenders/drawing-estimate-links";
import type {ProjectLinkList} from "@/lib/tenders/reviewed-project-links";
import type {ChatDocument} from "@/lib/tenders/document-chat";
import styles from "./TenderLoop.module.css";

const price=(v:number)=>v.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
type Props={workspaceId:string;tenderId:string;revision:number;documentKey:string;documents:readonly ChatDocument[];links:ProjectLinkList|null;onDocument:(id:string)=>void;onRow:(id:string,variants:string[])=>void};
function InterfaceCard({item,onDocument,onRow,estimateState}:{item:InterfaceEvidence;onDocument:Props["onDocument"];onRow:Props["onRow"];estimateState:"ready"|"empty"|"unavailable"}){
 const [draft,setDraft]=useState(false),e=item.source;
 return <details className={styles.documentSemanticCitation} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
  <summary style={{cursor:"pointer"}}><strong>{item.label}</strong><br/><small>{item.trades}</small><br/><span style={{display:"inline-block",background:item.qualified?"#fff2c9":"#e4edf9",color:"#332a26",padding:"2px 6px",borderRadius:6,marginTop:4}}>{item.qualified?"Warunek / wyłączenie do sprawdzenia":item.explicitAction?"Zapis czynności do weryfikacji":"Wzmianka o interfejsie"}</span><br/><small>{e.title} · {item.rowCount} kandydatów / powiązań · {item.reviewedCount} zatwierdzonych do cytatu</small></summary>
  <div className={styles.stack}>
   <small>{e.title} · v{e.version} · {e.pageLabel===undefined?"strona nieustalona":"str. "+e.pageLabel+" wg wyciągu"} · znak {e.offset+1}</small>
   <blockquote style={{overflowWrap:"anywhere"}}>{e.quote}</blockquote>
   {item.explicitResponsibility&&<p className={styles.notice}>W cytacie rozpoznano zapis dotyczący zakresu lub odpowiedzialności. Nie przypisujemy automatycznie wykonawcy; sprawdź brzmienie i pozostałe dokumenty.</p>}
   <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>onDocument(e.documentId)}>Zapisany dokument</button>{e.sourceUrl&&<a href={e.sourceUrl} target="_blank" rel="noopener noreferrer" className={styles.button}>Źródło ↗</a>}</div>
   <strong>Sprawdź: {item.check}</strong>
   <h4>Pozycje zapisanej wersji FULL</h4>
   {estimateState!=="ready"?<p className={styles.notice}>{estimateState==="empty"?"Brak pozycji FULL w zapisanej rewizji.":"Brak odczytanej aktualnej rewizji."} Nie można ocenić pokrycia.</p>:!item.rows.length?<p className={styles.notice}>Nie znaleziono kandydatów w opisach pozycji FULL ani zatwierdzonego powiązania do tego cytatu. To sygnał do kontroli, nie potwierdzony brak robót.</p>:item.rows.map(({row,reviewed})=><div key={row.id} className={styles.stack} style={{borderTop:"1px solid #b8c5d233",paddingTop:8}}>
    <span style={{color:"#332a26",background:reviewed?"#dcefe5":"#e4edf9",padding:"2px 6px",borderRadius:6,width:"fit-content",maxWidth:"100%"}}>{reviewed?"✓ Zatwierdzona relacja do cytatu":"Kandydat wg opisu pozycji"}</span>
    <strong>{row.label}</strong><small>{row.reference||"Bez odwołania"} · {row.quantity.toLocaleString("pl-PL")} {row.unit} · {row.lineCost===null?"brak potwierdzonej ceny":price(row.lineCost)+" netto (koszt całej pozycji)"}</small>
    <button type="button" className={styles.button} onClick={()=>onRow(row.id,["full"])}>Otwórz pozycję FULL</button>
   </div>)}
   {item.rowCount>item.rows.length&&<p className={styles.muted}>Pokazano {item.rows.length} z {item.rowCount} powiązań i kandydatów.</p>}
   <button type="button" className={styles.button} aria-expanded={draft} onClick={()=>setDraft(v=>!v)}>{draft?"Ukryj szkic pytania":"Szkic pytania do zamawiającego"}</button>
   {draft&&<label className={styles.field}>Szkic do sprawdzenia i skopiowania (nic nie wysłano)<textarea rows={6} readOnly value={`Prosimy o doprecyzowanie zakresu i odpowiedzialności w odniesieniu do zapisu „${e.quote}” (${e.title}${e.pageLabel===undefined?"":", str. "+e.pageLabel}). ${item.check} Prosimy wskazać, czy i w której pozycji przedmiaru należy uwzględnić te roboty.`}/></label>}
  </div>
 </details>;
}
export default function TenderTradeDependencies({workspaceId,tenderId,revision,documentKey,documents,links,onDocument,onRow}:Props){
 const [open,setOpen]=useState(false),[filter,setFilter]=useState("all"),[query,setQuery]=useState(""),[index,setIndex]=useState<DrawingEstimateIndex|null>(null),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!open||revision<=0)return;
  const ctrl=new AbortController();
  fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"estimate"}),{signal:ctrl.signal,cache:"no-store"}).then(async r=>{
   const body=await r.json();if(!r.ok||!body.estimates)throw Error("Nie udało się odczytać zapisanej wyceny.");
   const next=drawingEstimateIndex(body.estimates);if(!next.valid||next.revision!==revision)throw Error("Nie odczytano dokładnej aktualnej rewizji. Odśwież kartę postępowania.");
   if(!ctrl.signal.aborted){setIndex(next);setError("");}
  }).catch(e=>{if(!ctrl.signal.aborted){setIndex(null);setError(e instanceof Error?e.message:"Błąd odczytu wyceny.");}});
  return()=>ctrl.abort();
 },[open,revision,workspaceId,tenderId,retry]);
 const result=useMemo(()=>open?analyzeTradeDependencies(documents,index,revision,documentKey,links):null,[open,documents,index,revision,documentKey,links]);
 const visible=result?.items.filter(x=>(filter==="all"||x.kind===filter)&&[x.label,x.trades,x.source.quote,x.source.title,...x.rows.map(r=>r.row.label)].join(" ").toLocaleLowerCase("pl-PL").includes(query.trim().toLocaleLowerCase("pl-PL")))??[];
 return <section className={styles.documentSemanticPanel} aria-label="Mapa zależności branżowych" style={{minWidth:0,maxWidth:"100%"}}>
  <header className={styles.documentSemanticHeader}><div><h3>Mapa zależności branżowych</h3><p>Przejścia, zasilanie, automatyka, odtworzenia i granice zakresów.</p></div></header>
  <p className={styles.muted}>Wskazania tekstowe z aktualnych zapisanych wyciągów. To nie jest detekcja kolizji geometrycznych ani potwierdzenie brakującej pozycji. Branże są typowymi stronami interfejsu do weryfikacji, nie przypisaną umownie odpowiedzialnością. Nie sumujemy kosztów, nie zmieniamy wyceny.</p>
  <button type="button" className={styles.button} aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?"Zwiń mapę zależności":"Sprawdź zależności branżowe"}</button>
  {result&&<div className={styles.stack} aria-live="polite">
   <div className={styles.documentSemanticMetrics}><div><small>Wskazania</small><strong>{result.total}</strong></div><div><small>Odczytane wyciągi</small><strong>{result.coverage.readable}</strong></div><div><small>Pozycje FULL (odczytane)</small><strong>{result.estimateState==="unavailable"?"–":result.fullRows}</strong></div></div>
   <div style={{display:"flex",flexWrap:"wrap",gap:6}}>{INTERFACE_CATEGORIES.map(c=><button type="button" key={c.id} className={filter===c.id?styles.primary:styles.button} aria-pressed={filter===c.id} onClick={()=>setFilter(v=>v===c.id?"all":c.id)}>{c.label} ({result.counts[c.id]??0})</button>)}</div>
   <label className={styles.field}>Szukaj w cytatach i kandydatach<input value={query} onChange={e=>setQuery(e.target.value.slice(0,100))}/></label>
   {revision<=0?<p className={styles.notice}>Nie zapisano rewizji kosztorysu; analizuję tylko wyciągi.</p>:error?<div className={styles.notice} role="alert">{error} <button type="button" className={styles.button} onClick={()=>{setError("");setRetry(v=>v+1)}}>Ponów odczyt</button></div>:result.estimateState==="unavailable"?<p role="status">Odczytuję aktualną wycenę…</p>:null}
   {!result.reviewedAvailable&&<p className={styles.muted}>Brak kompletnej, aktualnej mapy zatwierdzonych relacji. Kandydaci nie są potwierdzeniem pokrycia.</p>}
   <p className={styles.muted}>Wyciągi dostępne: {result.coverage.readable}/{result.coverage.currentRecords}; fragmenty: {result.coverage.selectedPassages}/{result.coverage.totalPassages}; niejednoznaczne wersje: {result.ambiguous}; wyciągi przycięte: {result.coverage.truncated}. Limit {INTERFACE_LIMIT} wskazań. {result.capped?"Zakres częściowy, przekroczono limit odczytu. ":""}Wiersz może wystąpić przy kilku interfejsach; ceny są podglądem całej pozycji, a nie dodatkowym kosztem.</p>
   {!visible.length&&<p className={styles.notice}>Brak rozpoznanych wskazań w tym widoku. Nie oznacza braku zależności ani kompletności dokumentacji.</p>}
   {visible.map(item=><InterfaceCard key={item.key} item={item} onDocument={onDocument} onRow={onRow} estimateState={result.estimateState}/>)}
  </div>}
 </section>;
}
