"use client";
import {useState,type FormEvent} from "react";
import styles from "./TenderLoop.module.css";
import {MATRIX_FIELDS,MATRIX_DECISIONS,countMatrix,parseQualificationMatrix,readQualificationMatrix,type MatrixDecision,type MatrixField,type MatrixRows} from "@/lib/tenders/qualification-matrix";

type Props={checklist:unknown;wadium?:number|string|null;canWrite:boolean;busy:boolean;pendingClarifications:number;onSave:(rows:MatrixRows)=>Promise<boolean>};
const keys=Object.keys(MATRIX_FIELDS) as MatrixField[];
export default function TenderQualificationMatrix({checklist,wadium,canWrite,busy,pendingClarifications,onSave}:Props){
 const saved=readQualificationMatrix(checklist);
 const [rows,setRows]=useState<MatrixRows>(saved.rows),[error,setError]=useState("");
 const counts=countMatrix(saved.rows);
 function change(k:MatrixField,field:keyof MatrixRows[MatrixField],value:string){setRows(prev=>({...prev,[k]:{...prev[k],[field]:value}}));}
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setError("");const parsed=parseQualificationMatrix(rows);if(!parsed){setError("Aby zaznaczyć decyzję inną niż „Nie ustalono”, podaj wymóg, jego źródło oraz dowód lub uzasadnienie dotyczące firmy.");return}try{if(!await onSave(parsed))setError("Nie zapisano macierzy. Sprawdź aktualność karty.");}catch{setError("Nie zapisano macierzy. Spróbuj po odświeżeniu.");}}
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Macierz zgodności firmy z SWZ">
  <h3>Macierz zgodności firmy z SWZ</h3>
  <p className={styles.muted}>Zapisane decyzje zespołu: {counts.met} spełnia · {counts.notMet} nie spełnia · {counts.unknown} nie ustalono · {counts.notApplicable} nie dotyczy. Nie jest to automatyczna kwalifikacja ani zgoda na udział.</p>
  {saved.recordedAt&&<small>Ostatni zapis: {new Date(saved.recordedAt).toLocaleDateString("pl-PL",{timeZone:"Europe/Warsaw"})}. Sprawdź najnowszą SWZ i aktualność dowodów.</small>}
  {!!pendingClarifications&&<p className={styles.notice}>Są oczekujące wyjaśnienia zamawiającego. Zweryfikuj, czy decyzje w macierzy nadal obowiązują.</p>}
  {wadium!=null&&<p>Wadium zapisane na karcie: {new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"}).format(Number(wadium))}. Sama kwota nie potwierdza dostępności zabezpieczenia.</p>}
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
