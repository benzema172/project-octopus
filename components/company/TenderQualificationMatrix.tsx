"use client";
import {useState,type FormEvent} from "react";
import styles from "./TenderLoop.module.css";
import {MATRIX_FIELDS,MATRIX_DECISIONS,countMatrix,parseQualificationMatrix,readQualificationMatrix,type MatrixDecision,type MatrixField,type MatrixRows} from "@/lib/tenders/qualification-matrix";

import {FORMAL_KINDS,type TenderFormalAgentResult} from "@/lib/tenders/formal-agent-types";
import TenderActivityMark from "./TenderActivityMark";

type Props={checklist:unknown;wadium?:number|string|null;canWrite:boolean;busy:boolean;pendingClarifications:number;formal?:TenderFormalAgentResult|null;formalState?:"pending"|"ready"|"unavailable";visibleDocumentIds?:readonly string[];onDocument?:(id:string)=>void;onSave:(rows:MatrixRows)=>Promise<boolean>};
const keys=Object.keys(MATRIX_FIELDS) as MatrixField[];
export default function TenderQualificationMatrix({checklist,wadium,canWrite,busy,pendingClarifications,formal=null,formalState="unavailable",visibleDocumentIds=[],onDocument,onSave}:Props){
 const saved=readQualificationMatrix(checklist);
 const [rows,setRows]=useState<MatrixRows>(saved.rows),[error,setError]=useState("");
 const counts=countMatrix(saved.rows);
 const [showAll,setShowAll]=useState(false);const shown=showAll?formal?.evidence??[]:formal?.evidence.slice(0,6)??[];const visible=new Set(visibleDocumentIds);
 function change(k:MatrixField,field:keyof MatrixRows[MatrixField],value:string){setRows(prev=>({...prev,[k]:{...prev[k],[field]:value}}));}
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setError("");const parsed=parseQualificationMatrix(rows);if(!parsed){setError("Aby zaznaczyć decyzję inną niż „Nie ustalono”, podaj wymóg, jego źródło oraz dowód lub uzasadnienie dotyczące firmy.");return}try{if(!await onSave(parsed))setError("Nie zapisano macierzy. Sprawdź aktualność karty.");}catch{setError("Nie zapisano macierzy. Spróbuj po odświeżeniu.");}}
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Macierz zgodności firmy z SWZ">
  <h3>Macierz zgodności firmy z SWZ</h3>
  <p className={styles.muted}>Zapisane decyzje zespołu: {counts.met} spełnia · {counts.notMet} nie spełnia · {counts.unknown} nie ustalono · {counts.notApplicable} nie dotyczy. Nie jest to automatyczna kwalifikacja ani zgoda na udział.</p>
  {saved.recordedAt&&<small>Ostatni zapis: {new Date(saved.recordedAt).toLocaleDateString("pl-PL",{timeZone:"Europe/Warsaw"})}. Sprawdź najnowszą SWZ i aktualność dowodów.</small>}
  {!!pendingClarifications&&<p className={styles.notice}>Są oczekujące wyjaśnienia zamawiającego. Zweryfikuj, czy decyzje w macierzy nadal obowiązują.</p>}
  {wadium!=null&&<p>Wadium zapisane na karcie: {new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"}).format(Number(wadium))}. Sama kwota nie potwierdza dostępności zabezpieczenia.</p>}
  <div className={styles.listItem} aria-label="Agent warunków formalnych">
   <strong>Agent warunków formalnych</strong>
   <small>{formalState==="pending"?<>Trwa odczyt dokumentacji. <TenderActivityMark label="Odczyt warunków formalnych" detail="Wspólny lokalny odczyt bieżących wyciągów."/></>:formalState!=="ready"||!formal?"Brak potwierdzonego odczytu warunków.":formal.evidence.length?`${formal.coverage.found} cytatów · ${formal.coverage.readable}/${formal.coverage.series} serii z tekstem${formal.coverage.partial?" · odczyt częściowy":""}`:"Nie znaleziono jednoznacznych kandydatur w zapisanych wyciągach."}</small>
   {!!formal?.opposed.length&&<p role="status" className={styles.notice}>Różne wskazania: {formal.opposed.map(k=>FORMAL_KINDS[k]).join(", ")}. Sprawdź najnowszą SWZ i części zamówienia; agent nie rozstrzyga.</p>}
   {formal&&<details className={styles.scopeEvidence}><summary>Warunki i odwołania do dokumentacji {formal.evidence.length>0&&`(${formal.evidence.length})`}</summary>
    {formal.coverage.reasons.map(reason=><small key={reason}>{reason}</small>)}
    {shown.map(e=><article key={e.id} className={styles.listItem}><strong>{FORMAL_KINDS[e.kind]} · {e.requirement==="required"?"Wskazanie obowiązku":e.requirement==="not_required"?"Wskazanie braku obowiązku":"Do weryfikacji"}</strong>
     <small>{e.title} · v{e.version} · {e.page===null?"strona nieustalona":"s. "+e.page}</small><blockquote className={styles.body}>{e.quote}</blockquote>
     <div className={styles.actions}>{onDocument&&visible.has(e.documentId)&&<button type="button" className={styles.button} onClick={()=>onDocument(e.documentId)}>Otwórz zapisany wyciąg</button>}{e.sourceUrl&&<a className={styles.button} target="_blank" rel="noopener noreferrer" href={e.sourceUrl}>Źródło ↗</a>}</div></article>)}
    {formal.evidence.length>6&&<button type="button" className={styles.button} onClick={()=>setShowAll(v=>!v)}>{showAll?"Pokaż mniej":"Pokaż pozostałe warunki"}</button>}
   </details>}
   <small>Wskazówki z wyciągów, nie pełna kontrola SWZ. Nie potwierdzają spełnienia warunku ani nie zmieniają zapisanych decyzji firmy.</small>
  </div>
  <p className={styles.muted}>Wpisuj dokładny warunek z dokumentacji i odnośnik (plik, numer punktu, strona, wersja), potem sprawdzoną informację o firmie. Bez dowodu pozostaw „Nie ustalono”. Nie wpisuj danych wrażliwych ani PESEL.</p>
  {canWrite?<details><summary>Uzupełnij wymagania i dowody</summary><form className={styles.stack} onSubmit={submit}>
   {keys.map(k=><fieldset className={styles.grid} key={k}><legend>{MATRIX_FIELDS[k]}</legend>
    <label className={styles.field}>Wymóg SWZ<textarea maxLength={600} value={rows[k].requirement} onChange={e=>change(k,"requirement",e.target.value)}/></label>
    <label className={styles.field}>Źródło wymogu<input maxLength={300} value={rows[k].source} onChange={e=>change(k,"source",e.target.value)}/></label>
    <label className={styles.field}>Dowód firmy / uzasadnienie<textarea maxLength={600} value={rows[k].companyEvidence} onChange={e=>change(k,"companyEvidence",e.target.value)}/></label>
    <label className={styles.field}>Decyzja po weryfikacji<select value={rows[k].decision} onChange={e=>change(k,"decision",e.target.value as MatrixDecision)}>{Object.entries(MATRIX_DECISIONS).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
   </fieldset>)}
   {error&&<p role="alert" className={styles.alert}>{error}</p>}<button type="submit" className={styles.primary} disabled={busy}>Zapisz macierz kwalifikacji</button>
  </form></details>:null}
  <ul className={styles.stack}>{keys.map(k=><li className={styles.listItem} key={k}><strong>{MATRIX_FIELDS[k]} · {MATRIX_DECISIONS[saved.rows[k].decision]}</strong>{saved.rows[k].requirement&&<p>Wymóg: {saved.rows[k].requirement}</p>}{saved.rows[k].source&&<small>Źródło: {saved.rows[k].source}</small>}{saved.rows[k].companyEvidence&&<p>Dowód firmy: {saved.rows[k].companyEvidence}</p>}</li>)}</ul>
 </section>;
}
