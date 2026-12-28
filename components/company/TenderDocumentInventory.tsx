"use client";
import {useMemo} from "react";
import styles from './TenderLoop.module.css';
import {documentInventory,registeredSource,INVENTORY_BRANCHES,type InventoryDocument} from '@/lib/tenders/document-inventory';
type Item=ReturnType<typeof documentInventory>['packages'][number];
export default function TenderDocumentInventory({documents,procedureSource,history,onDocument}:{documents:readonly InventoryDocument[];procedureSource?:string|null;history?:{total:number|null;partial:boolean};onDocument?:(id:string)=>void}){
 const inventory=useMemo(()=>documentInventory(documents,history),[documents,history]),source=registeredSource(procedureSource);
 const present=inventory.types.filter(t=>t.packages.length),missing=inventory.types.filter(t=>!t.packages.length),branchCount=new Set(inventory.packages.flatMap(p=>p.branches.map(b=>b.branch))).size;
 const warnings=inventory.packages.filter(p=>p.warnings.length).length;
 return <section className={styles.stack} aria-label="Inwentaryzacja dokumentacji">
  <h3>Agent dokumentów i branż</h3>
  <div className={styles.listItem}>
   <strong>{inventory.read}/{history?(history.total??"?"):documents.length} wersji · {inventory.packages.length} serii · {present.length}/{inventory.types.length} typów · {branchCount} branż</strong>
   <small>{inventory.partial?"Odczyt częściowy / do kontroli": "Przejrzano zapisane rekordy"}{warnings>0?` · ${warnings} serii z ostrzeżeniami`:""}. Typ i branża to wskazówki z tytułu lub dosłownego nagłówka, nie potwierdzenie zakresu robót ani kompletności plików.</small>
   {inventory.historyPartial&&<small>Lista wersji niepełna lub liczba rekordów nieustalona.</small>}{inventory.limited&&<small>Limit odczytu: 150 rekordów.</small>}{inventory.invalid>0&&<small>Nieprawidłowe identyfikatory lub tytuły: {inventory.invalid}.</small>}
  </div>
  {present.map(t=><details className={styles.listItem} key={t.type}><summary><strong>{t.label}</strong> · {t.packages.length} serii{t.packages.some(p=>p.warnings.length)?" · sprawdź":""}</summary>{t.packages.map(p=><InventoryItem key={p.key} item={p} onDocument={onDocument}/>)}</details>)}
  {missing.length>0&&<details className={styles.scopeEvidence}><summary>Typy nieodnalezione w zapisanych rekordach ({missing.length})</summary><p className={styles.muted}>{missing.map(t=>t.label).join(" · ")}. Nie oznacza to, że dokumenty są wymagane lub ich brakuje w pełnej dokumentacji.</p></details>}
  {inventory.unknown.length>0&&<details className={styles.listItem}><summary>Do ręcznej klasyfikacji ({inventory.unknown.length})</summary>{inventory.unknown.map(p=><InventoryItem key={p.key} item={p} onDocument={onDocument}/>)}</details>}
  {inventory.revisionCandidates.length>0&&<details className={styles.listItem}><summary>Podobne nazwy z oznaczeniem rewizji ({inventory.revisionCandidates.length})</summary>
   <p className={styles.muted}>Możliwe powiązania nazw, nie połączono różnych plików i nie wybrano aktywnej rewizji.</p>{inventory.revisionCandidates.map((group,i)=><div className={styles.listItem} key={group.map(g=>g.key).join(":")+i}>{group.map(g=><div key={g.key}><small>{g.title} · oznaczenie {g.label}</small>{g.documentId&&onDocument&&<button type="button" className={styles.button} onClick={()=>onDocument(g.documentId!)}>Otwórz zapisany wyciąg</button>}</div>)}</div>)}
  </details>}
  <p className={styles.muted}>Sprawdź oficjalny spis załączników (także zawartość ZIP), porównaj z listą i uzupełnij brakujące źródła.</p>
  {source&&<a href={source} target="_blank" rel="noopener noreferrer" className={styles.button}>Otwórz zapisane źródło postępowania ↗</a>}
 </section>;
}
function InventoryItem({item,onDocument}:{item:Item;onDocument?:(id:string)=>void}){
 const source=registeredSource(item.latest?.source_url),others=item.items.filter(doc=>doc!==item.latest);
 return <details className={styles.scopeEvidence}><summary>{item.title} · {item.items.length} × {item.latest?`najwyższa zapisana v${item.max}`:"wersja nieustalona"}{item.warnings.length>0?" · sprawdź":""}</summary>
  {item.typeBasis&&<small>Typ z {item.typeBasis==="title"?"tytułu":"nagłówka zapisanego wyciągu"}.</small>}
  {item.warnings.length>0&&<ul>{item.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
  {item.branches.length>0&&<div className={styles.listItem}><strong>Wskazania branżowe</strong>{item.branches.map(b=><div key={b.branch+":"+b.basis}><small>{INVENTORY_BRANCHES[b.branch]} · {b.basis==="title"?"tytuł":"nagłówek"} · v{b.version??"?"}</small><blockquote className={styles.body}>{b.quote}</blockquote></div>)}</div>}
  {item.headerEvidence.length>0&&<details><summary>Nagłówki odczytane z wyciągu</summary>{item.headerEvidence.map(h=><blockquote key={h.offset} className={styles.body}>{h.quote}</blockquote>)}</details>}
  <div className={styles.actions}>{item.latest&&onDocument&&<button type="button" className={styles.button} onClick={()=>onDocument(item.latest!.id)}>Otwórz bieżący zapisany wyciąg</button>}{source&&<a className={styles.button} href={source} target="_blank" rel="noopener noreferrer">Źródło bieżącej zapisanej wersji ↗</a>}</div>
  {others.length>0&&<details><summary>{item.latest?"Pozostałe wersje":"Wszystkie zapisane wersje do weryfikacji"} ({others.length})</summary>{others.map((doc,i)=>{const link=registeredSource(doc.source_url);return <div key={doc.id+":"+i} className={styles.actions}><small>{doc.title} · v{doc.version??'?'} · {doc.content_excerpt?.trim()?'zapisany wyciąg':'brak wyciągu'}</small>{onDocument&&<button className={styles.button} type="button" onClick={()=>onDocument(doc.id)}>Otwórz zapisany wyciąg</button>}{link&&<a className={styles.button} href={link} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div>;})}</details>}
 </details>;
}
