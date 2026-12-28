"use client";
import TenderActivityMark from "./TenderActivityMark";
import { tenderFit } from "../../lib/tenders/fit-score";
import styles from "./TenderLoop.module.css";
import intelligenceStyles from "./TenderIntelligence.module.css";
import fitStyles from "./TenderFitScore.module.css";

const preferenceLabels={supported:"Źródłowy sygnał zgodności",review:"Warto zweryfikować",outside:"Poza bieżącym promieniem",unconfigured:"Brak konfiguracji preferencji",no_signal:"Brak rozpoznanego dopasowania"} as const;
const statusLabels={match:"Dopasowane",mismatch:"Niedopasowane",unknown:"Nieustalone"} as const;
export default function TenderFitScore({input,onEdit,onDocument,visibleDocumentIds=[]}:{input:Parameters<typeof tenderFit>[0];onEdit?:()=>void;onDocument?:(id:string)=>void;visibleDocumentIds?:readonly string[]}){
 const fit=tenderFit(input);const p=fit.preference,visible=new Set(visibleDocumentIds);
 const display=fit.score!==null?`${fit.score}%`:fit.coverage===0?"—":`${fit.lower}–${fit.upper}%`;
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Dopasowanie do firmy">
  <div className={styles.toolbar}><h3>Dopasowanie do firmy</h3><span className={intelligenceStyles.badge} data-level={fit.score!==null?"info":"review"}>{fit.score!==null?"Wszystkie kryteria ocenione":"Ocena częściowa"}</span></div>
  <div className={intelligenceStyles.metrics}><div data-level="info"><strong>{display}</strong><small>Ocena 0–100%</small></div><div data-level="info"><strong>{fit.coverage}%</strong><small>Pokrycie danych oceny</small></div><div data-level="info"><strong>{fit.formalChecked}/{fit.formalTotal}</strong><small>Sprawdzenia formalne</small></div></div>
  <div role="img" aria-label={`Punkty potwierdzone ${fit.lower} ze 100, nierozstrzygnięte ${100-fit.coverage}, niedopasowane ${fit.coverage-fit.lower}`} className={fitStyles.bar}>
   <span data-state="match" style={{flexBasis:`${fit.lower}%`}}/><span data-state="unknown" style={{flexBasis:`${100-fit.coverage}%`}}/><span data-state="mismatch" style={{flexBasis:`${fit.coverage-fit.lower}%`}}/>
  </div>
  <details className={styles.auditGroup}><summary>Kryteria i sposób oceny</summary><p className={styles.muted}>Przedział uwzględnia nieustalone kryteria, a nie przyznaje im zera. Wagi: zasięg 40 pkt, zakres 30 pkt, kwalifikacje 30 pkt. To nie prawdopodobieństwo wygranej ani automatyczna decyzja o starcie.</p>
  <ul className={fitStyles.rows}>{fit.criteria.map(item=><li key={item.id} data-state={item.status}><div><strong>{item.label}</strong><span>{item.explanation}</span></div><small>{statusLabels[item.status]} · {item.weight} pkt</small></li>)}</ul></details>
  <div className={fitStyles.preference} aria-label="Agent dopasowania do preferencji">
   <div className={styles.toolbar}><strong>Agent dopasowania do preferencji</strong><span className={intelligenceStyles.badge} data-level={p.priority==="supported"?"info":"review"}>{preferenceLabels[p.priority]}</span></div>
   <small>{p.areaLabel??"Bieżący profil"}{p.radiusKm!==null?" · "+p.radiusKm+" km w linii prostej":""} · {p.locationLabel}</small>
   <small>{p.matchedLabels.join(", ")||"Nie znaleziono branży zgodnej z profilem"}{p.titleKeywords||p.scopeKeywords?" · rozpoznano frazę z profilu":""}.</small>
   <small>{p.scopeState==="pending"?<>Trwa odczyt zakresu. <TenderActivityMark label="Dopasowanie zakresu do profilu" detail="Korzysta z odczytu dokumentów, bez dodatkowego zapytania."/></>:p.scopeState==="unavailable"?"Brak potwierdzonego odczytu zakresu.":p.scopePartial?"Częściowy odczyt zakresu.":"Przejrzano zapisane wyciągi."} {p.cpv.status==="verified"?"CPV z pierwotnego ogłoszenia.":p.cpv.status==="coarse"?"CPV zbyt ogólne do branży.":"Brak aktualnego potwierdzenia CPV."}</small>
   {p.reviewStale&&<small>Oczekujące wyjaśnienia: ponownie zweryfikuj dopasowanie.</small>}
   {p.contextSignals.length>0&&<small>W dokumentach występuje także kontekst lub ograniczenie: {p.contextSignals.join(", ")}. Wymaga sprawdzenia.</small>}
   {(p.signals.length>0||p.outsideProfile.length>0||p.cpv.codes.length>0)&&<details className={styles.scopeEvidence}><summary>Dlaczego takie dopasowanie?</summary>
    {p.cpv.codes.length>0&&<small>CPV: {p.cpv.codes.join(", ")} {p.cpv.source&&<a className={styles.button} href={p.cpv.source} target="_blank" rel="noopener noreferrer">Ogłoszenie ↗</a>}</small>}
    {p.signals.map(s=><div key={s.industry} className={styles.listItem}><strong>{s.label}{!s.title&&!s.cpv&&!s.works&&!s.boq?" · wyłącznie kontekst":""}</strong><small>{[s.title?"Tytuł":null,s.cpv?"CPV":null,s.works+s.boq>0?"Cytaty robót: "+(s.works+s.boq):null,s.context?"Kontekst / ograniczenia: "+s.context:null].filter(Boolean).join(" · ")}</small>
      {s.sourceEvidence.map(e=><article key={e.id} className={fitStyles.source}><small>{e.title} · v{e.version} · {e.page===null?"strona nieustalona":"s. "+e.page}</small><blockquote className={styles.body}>{e.quote}</blockquote><div className={styles.actions}>{onDocument&&visible.has(e.documentId)&&<button type="button" className={styles.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>}{e.sourceUrl&&<a className={styles.button} href={e.sourceUrl} target="_blank" rel="noopener noreferrer">Źródło ↗</a>}</div></article>)}
    </div>)}
    {p.outsideProfile.length>0&&<small>Inne branże rozpoznane w tytule: {p.outsideProfile.join(", ")}. Nie przesądza o odrzuceniu.</small>}
   </details>}
   <small className={styles.muted}>Automatyczne wskazówki nie potwierdzają kwalifikacji ani nie zmieniają decyzji i punktów formalnych.</small>
  </div>
  {onEdit&&<div><button type="button" className={styles.button} onClick={onEdit}>Uzupełnij ocenę zakresu i kwalifikacji</button></div>}
 </section>;
}
