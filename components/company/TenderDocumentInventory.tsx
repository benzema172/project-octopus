"use client";
import styles from './TenderLoop.module.css';
import visual from './TenderIntelligence.module.css';
import {documentInventory,registeredSource,type InventoryDocument} from '@/lib/tenders/document-inventory';
export default function TenderDocumentInventory({documents,procedureSource}:{documents:readonly InventoryDocument[];procedureSource?:string|null}){
 const inventory=documentInventory(documents),source=registeredSource(procedureSource),covered=inventory.types.filter(t=>t.packages.length).length;
 return <section className={styles.stack} aria-label="Inwentaryzacja dokumentacji">
 <h3>Inwentaryzacja dokumentacji</h3>
 <p className={styles.muted}>Na podstawie zapisanych tytułów, linków i wyciągów. To nie jest potwierdzenie kompletności, aktualności ani obowiązkowości dokumentów; pliki nie zostały automatycznie pobrane ani zweryfikowane.</p>
 <div className={visual.metrics}><div data-level="info"><strong>{documents.length}</strong><small>Widoczne rekordy wersji</small></div><div data-level="info"><strong>{inventory.packages.length}</strong><small>Unikalne tytuły</small></div><div data-level="review"><strong>{covered}/{inventory.types.length}</strong><small>Typy rozpoznane po tytule</small></div></div>
 {inventory.limited&&<p className={styles.notice}>Odczyt ograniczony do maksymalnie 75 zapisanych wersji; starsze rekordy mogą nie być widoczne.</p>}
 <ul className={visual.rows}>{inventory.types.map(t=><li key={t.type} data-level={t.packages.length?'info':'review'}><div><strong>{t.label}</strong><p>{t.packages.length?`${t.packages.length} zapisanych tytułów`:'Nie rozpoznano w widocznych rekordach — sprawdź źródło; mogą nie być wymagane.'}</p>{t.packages.map(p=><InventoryItem key={p.title} item={p}/>)}</div></li>)}</ul>
 {inventory.unknown.length>0&&<details><summary>Do ręcznej klasyfikacji ({inventory.unknown.length})</summary>{inventory.unknown.map(p=><InventoryItem key={p.title} item={p}/>)}</details>}
 <p className={styles.muted}>Sprawdź oficjalny spis załączników (także zawartość ZIP), porównaj z listą i dodaj brakujące tytuły oraz źródła w formularzu poniżej.</p>
 {source&&<a href={source} target="_blank" rel="noopener noreferrer" className={styles.button}>Otwórz zapisane źródło postępowania ↗</a>}
 </section>;
}
function InventoryItem({item}:{item:ReturnType<typeof documentInventory>['packages'][number]}){
 const source=registeredSource(item.latest?.source_url);
 return <details className={styles.listItem}><summary>{item.title} · {item.items.length} × {item.max!==null?`najwyższa zapisana v${item.max}`:'wersja nieustalona'}</summary>
 {item.warnings.length>0&&<ul>{item.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
 {source&&<p><a href={source} target="_blank" rel="noopener noreferrer">Zarejestrowany link najwyższej zapisanej wersji ↗</a></p>}
 {item.items.map(doc=>{const link=registeredSource(doc.source_url);return <p key={doc.id}>Wersja {doc.version??'?'}, {doc.content_excerpt?.trim()?'zapisany wyciąg':'brak wyciągu'}{link&&<> · <a href={link} target="_blank" rel="noopener noreferrer">zarejestrowany link ↗</a></>}</p>;})}
 </details>;
}
