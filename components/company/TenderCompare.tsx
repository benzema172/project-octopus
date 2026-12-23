"use client";
import styles from "./TenderLoop.module.css";
import compareStyles from "./TenderIntelligence.module.css";
import {PHASES,tenderLocation,type TenderCoordinates,type Phase} from "./tender-loop-view";
import {classifyTenderValue,positivePln,valueBasisLabel,VALUE_KIND_LABELS,type StoredValueThresholds,type TenderValue} from "../../lib/tenders/value";
import {classifyPlannedValue,type PlannedTenderValue} from "../../lib/tenders/planned-value";
import {deadlineInfo} from "../../lib/tenders/offer-review";
import type {ReactNode} from "react";
type Profile={center_lat:number|null;center_lon:number|null;radius_km:number}&StoredValueThresholds;
type Candidate={id:string;title:string;status:Phase;reference?:string|null;buyer?:string|null;source?:string|null;source_url?:string|null;procedure_url?:string|null;offer_deadline?:string|null;questions_deadline?:string|null;site_visit_at?:string|null;wadium?:number|string|null;updated_at?:string|null}&TenderCoordinates&TenderValue&PlannedTenderValue;
const date=(v?:string|null)=>v&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat("pl-PL",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Warsaw"}).format(new Date(v)):"Nie ustalono";
const money=(n:number)=>new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:2}).format(n);
function link(url:string|null|undefined,label:string){try{const u=new URL(url??"");return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?<a href={u.href} target="_blank" rel="noopener noreferrer">{label} ↗</a>:null;}catch{return null;}}
function amount(row:Candidate,profile:Profile){
 const tier=classifyTenderValue(row,profile),n=positivePln(row.value_pln);
 if(tier&&n!==null)return <><strong>{tier} · {money(n)} {valueBasisLabel(row.value_basis)}</strong><small>{row.value_kind&&VALUE_KIND_LABELS[row.value_kind]}</small>{link(row.value_source_url,"Źródło wartości")}</>;
 const planned=classifyPlannedValue(row,profile),p=positivePln(row.planned_value_pln);
 if(planned&&p!==null)return <><strong>~{planned} · {money(p)} netto</strong><small>Orientacyjnie z planu, nie budżet ani oferta</small>{link(row.planned_value_source_url,"Źródło planu")}</>;
 return "Nie ustalono";
}
export default function TenderCompare({rows,profile,now,onOpen,onReset}:{rows:readonly Candidate[];profile:Profile;now:number;onOpen:(id:string)=>void;onReset:()=>void}){
 if(rows.length<1)return null;
 const fields:{label:string;value:(row:Candidate)=>ReactNode}[]=[
  {label:"Etap",value:row=><span className={styles.chip} data-phase={row.status}>{PHASES[row.status]}</span>},
  {label:"Termin ofert",value:row=><>{date(row.offer_deadline)}<small className={styles.deadline} data-state={deadlineInfo(row.offer_deadline,now).state}>{deadlineInfo(row.offer_deadline,now).label}</small></>},
  {label:"Termin pytań",value:row=>date(row.questions_deadline)},
  {label:"Wizja lokalna",value:row=>date(row.site_visit_at)},
  {label:"Miejsce robót",value:row=><>{row.work_location||"Nie ustalono"}<small>{tenderLocation(row,profile).label}</small></>},
  {label:"Wartość",value:row=>amount(row,profile)},
  {label:"Wadium",value:row=>{const n=positivePln(row.wadium);return n!==null?money(n):row.wadium===0||row.wadium==="0"?"0 zł · zapisane":"Nie ustalono";}},
  {label:"Zamawiający",value:row=>row.buyer||"Nie ustalono"},
  {label:"Numer",value:row=>row.reference||"Nie ustalono"},
  {label:"Źródło",value:row=>link(row.source_url,row.source?.toUpperCase()||"Ogłoszenie")||"Nie ustalono"},
 ];
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Porównanie postępowań">
  <div className={styles.toolbar}><h3>Porównanie postępowań ({rows.length}/3)</h3><button type="button" className={styles.button} onClick={onReset}>Wyczyść wybór</button></div>
  <p className={styles.muted}>Dane z bieżącej strony. Nie tworzą rankingu ofert, a brak wartości nie oznacza zera. Zmiana filtrów lub strony czyści wybór. Na telefonie przesuń tabelę w bok.</p>
  {rows.length===1?<p className={styles.notice}>Wybierz kolejne postępowanie, aby porównać warunki obok siebie.</p>:<div className={compareStyles.compareScroll} tabIndex={0} role="region" aria-label="Przewijane porównanie">
   <table className={compareStyles.compareTable}><thead><tr><th scope="col">Kryterium</th>{rows.map(row=><th key={row.id} scope="col"><button type="button" className={styles.button} onClick={()=>onOpen(row.id)}>{row.title} ↗</button></th>)}</tr></thead><tbody>{fields.map(field=><tr key={field.label}><th scope="row">{field.label}</th>{rows.map(row=><td key={row.id}>{field.value(row)}</td>)}</tr>)}</tbody></table>
  </div>}
 </section>;
}
