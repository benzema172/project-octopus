"use client";
import {useState} from 'react';
import {DRAFT_FIELDS,MAX_DRAFT_ROWS,inspectFormDraft,formDraftText,type DraftCase,type DraftField,type DraftRow} from '@/lib/tenders/form-draft';
import styles from './TenderLoop.module.css';
const row=(field:DraftField):DraftRow=>({field,label:DRAFT_FIELDS[field],manual:'',evidence:'',reviewed:false});
export default function TenderFormDraft({tender}:{tender:DraftCase}) {
 const [template,setTemplate]=useState(''),[rows,setRows]=useState<DraftRow[]>(()=>['title','reference','buyer','bidder','nip','address','representative','email','net','vat','gross','warranty'].map(f=>row(f as DraftField)));
 const [notice,setNotice]=useState('');
 const result=inspectFormDraft(tender,template,rows);
 const update=(i:number,patch:Partial<DraftRow>)=>{setNotice('');setRows(old=>old.map((r,j)=>i===j?{...r,...patch,reviewed:patch.reviewed??false}:((r.field==='gross'&&['net','vat'].includes(old[i].field))?{...r,reviewed:false}:r)));};
 const changeField=(i:number,field:DraftField)=>{setNotice('');setRows(old=>old.map((r,j)=>i===j?row(field):r.field==='gross'?{...r,reviewed:false}:r));};
 const resetReviews=()=>setRows(old=>old.map(r=>({...r,reviewed:false})));
 function download(){const url=URL.createObjectURL(new Blob([formDraftText(tender,template,rows)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='TenderLoop-szkic-roboczy.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);setNotice('Pobrano lokalny szkic. Nic nie wysłano.');}
 return <details className={`${styles.panel} ${styles.stack}`}><summary>Przygotuj szkic formularza ofertowego</summary><div className={styles.stack}>
  <p className={styles.muted}>Dopasuj pola do bieżącego formularza zamawiającego. Dane sprawy pochodzą z rejestru; dane wykonawcy, źródła i cena wymagają wpisania oraz potwierdzenia. Szkic pozostaje wyłącznie w tej karcie do jej zamknięcia; pobierz kopię przed zmianą sprawy. Bez podpisu, wysyłki, zapisu w bazie lub wypełnienia zewnętrznej platformy.</p>
  <label className={styles.field}>Nazwa formularza, załącznik i wersja<input maxLength={300} value={template} onChange={e=>{setTemplate(e.target.value);resetReviews();}} placeholder="np. Załącznik 1 – Formularz, wersja z dnia…"/></label>
  <p role="status" className={styles.notice}>{result.fields.filter(f=>!f.issue).length}/{rows.length} pól potwierdzonych. {result.ready?'Wprowadzone pola sprawdzone; porównaj z pełnym formularzem.':'Szkic wymaga uzupełnienia.'}</p>
  {result.blockers.map(b=><p key={b} className={styles.muted}>{b}</p>)}
  {rows.map((r,i)=>{const v=result.fields[i],derived=['title','reference','buyer','gross'].includes(r.field);return <fieldset className={`${styles.panel} ${styles.stack}`} key={i}><legend>Pole {i+1}</legend><div className={styles.grid}><label className={styles.field}>Rodzaj pola<select value={r.field} onChange={e=>changeField(i,e.target.value as DraftField)}>{Object.entries(DRAFT_FIELDS).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><label className={styles.field}>Nazwa z formularza<input value={r.label} maxLength={160} onChange={e=>update(i,{label:e.target.value})}/></label>
   {derived?<div><strong>Proponowana wartość</strong><p style={{overflowWrap:'anywhere'}}>{v.value||'Nie ustalono'}</p><small style={{overflowWrap:'anywhere'}}>{v.source}</small></div>:<><label className={styles.field}>Wartość<input maxLength={500} value={r.manual} onChange={e=>update(i,{manual:e.target.value})}/></label><label className={styles.field}>Źródło / odwołanie<input maxLength={300} value={r.evidence} onChange={e=>update(i,{evidence:e.target.value})} placeholder="Dokument, strona, potwierdzona kalkulacja…"/></label></>}
   </div><label><input type="checkbox" checked={r.reviewed} onChange={e=>update(i,{reviewed:e.target.checked})}/> Sprawdzono pole z aktualnym formularzem</label>{v.issue&&<small className={styles.muted}>{v.issue}</small>}<div><button type="button" className={styles.button} onClick={()=>setRows(old=>old.filter((_,j)=>i!==j).map(r=>r.field==='gross'?{...r,reviewed:false}:r))}>Usuń pole</button></div></fieldset>;})}
  <div className={styles.actions}><button type="button" className={styles.button} disabled={rows.length>=MAX_DRAFT_ROWS} onClick={()=>setRows(old=>[...old,row('custom')])}>Dodaj pole</button><button type="button" className={styles.primary} onClick={download} disabled={!rows.length}>Pobierz {result.ready?'szkic':'niekompletny szkic'} TXT</button></div>{notice&&<p role="status">{notice}</p>}<small>VAT mieszany, rozbicie na części i pozostałe wymagania uzupełnij zgodnie z formularzem. Nie obliczamy automatycznie ceny z kosztorysu ani nie ustalamy danych firmy.</small>
 </div></details>;
}
