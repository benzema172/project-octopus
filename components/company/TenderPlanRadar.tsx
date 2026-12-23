"use client";
import {useState} from "react";
import {importPlanRadar,mergePlanRadar,latestPlanVersions,type PlanOpportunity,type PlanChange} from "@/lib/tenders/plan-radar";
import s from "./TenderRotationSettings.module.css";
const labels:Record<PlanChange,string>={added:"Dodana pozycja",changed:"Zmieniona pozycja",withdrawn:"Rezygnacja z pozycji",none:"Bez zmian",unknown:"Status nieustalony"};
export default function TenderPlanRadar(){
 const [records,setRecords]=useState<PlanOpportunity[]>([]),[errors,setErrors]=useState<string[]>([]),[query,setQuery]=useState(""),[includeWithdrawn,setIncludeWithdrawn]=useState(false);
 const versions=latestPlanVersions(records);
 const rows=records.filter(r=>(includeWithdrawn||r.change!=="withdrawn")&&r.title.toLocaleLowerCase("pl-PL").includes(query.toLocaleLowerCase("pl-PL")));
 return <details className={s.panel}><summary className={s.summary}><span><b>Radar planów zamówień</b><small>Planowane możliwości · ręczny import pozycji oficjalnego planu</small></span><strong>{records.length} pozycji</strong></summary>
 <p className={s.notice}>Plany to zapowiedzi, nie ogłoszone przetargi. Nie oznaczają dostępności, potwierdzonego zakresu robót ani budżetu. Nie ustalamy lokalizacji na podstawie siedziby zamawiającego. Dane są podglądem bieżącej sesji, bez automatycznego importu do rejestru.</p>
 <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const r=importPlanRadar({ref:String(f.get("ref")),planYear:Number(f.get("year")),publicationDate:String(f.get("publication")),rows:String(f.get("rows")),verified:f.get("verified")==="on"});if(r.errors.length){setErrors(r.errors);return;}const merged=mergePlanRadar(records,r.records);setErrors(merged.errors);if(!merged.errors.length)setRecords(merged.records);}} className={s.actions} style={{display:"grid",gap:10}}>
 <label className={s.field}>Pełny numer planu i wersji BZP<input name="ref" placeholder="2026/BZP 00025184/11/P" required maxLength={50}/></label>
 <label className={s.field}>Rok planu (nie zawsze rok publikacji)<input name="year" type="number" min={2020} max={2100} required/></label>
 <label className={s.field}>Data publikacji wersji<input name="publication" type="date" required/></label>
 <label className={s.field}>Pozycje przepisane ze źródła (maks. 100 wierszy)<textarea name="rows" rows={6} maxLength={60000} required placeholder={"1.1.18\tPrzebudowa ulicy W. Janta - Połczyńskiego w Łeknie\t1 054 030,01\tIV kwartał 2026\tdodana pozycja\t3"} /></label>
 <small>Wklej 6 kolumn z arkusza: pozycja, dokładny tytuł, kwota orientacyjna netto PLN, planowany kwartał/miesiąc, aktualizacja, strona PDF. Przy braku kwoty, okresu lub aktualizacji pozostaw pustą kolumnę. Aktualizacja: dodana pozycja, zmieniona pozycja, rezygnacja z pozycji, bez zmian.</small>
 <label><input type="checkbox" name="verified" required/> Potwierdzam zgodność przepisanych danych ze wskazaną wersją oficjalnego planu.</label>
 <button type="submit" className={s.button}>Dodaj do podglądu</button>
 </form>{errors.length>0&&<div className={s.error} role="alert">{errors.map(msg=><p key={msg}>{msg}</p>)}</div>}
 {records.length>0&&<><label className={s.field}>Filtruj tytuły<input value={query} onChange={e=>setQuery(e.target.value)}/></label><label><input type="checkbox" checked={includeWithdrawn} onChange={e=>setIncludeWithdrawn(e.target.checked)}/> Pokaż wycofane pozycje</label>
 <p className={s.muted}>Pokazano {rows.length} z {records.length} pozycji. Brak pozycji w niepełnym imporcie nowszej wersji nie oznacza rezygnacji. Dokładny termin i lokalizację sprawdź w ogłoszeniu.</p>
 <div className={s.coverageRows}>{rows.map(r=><article key={r.family+":"+r.position} className={s.coverageRow}><div><b style={{overflowWrap:"anywhere"}}>{r.title}</b><small>{r.ref} · poz. {r.position}</small><small>{labels[r.change]}{r.version<versions[r.family]?" · starsza obserwacja, sprawdź nową wersję":""}</small></div><div><b>{r.amountNet===null?"Wartość nieustalona":r.amountNet.toLocaleString("pl-PL",{style:"currency",currency:"PLN"})+" netto (plan)"}</b><small>Plan {r.planYear} · {r.period||"okres nieustalony"}</small><small>Publikacja {r.publicationDate} · miejsce robót niezweryfikowane</small><a className={s.button} href={r.source} target="_blank" rel="noreferrer">Oficjalny plan · str. {r.page}</a></div></article>)}</div></>}
 </details>;
}
