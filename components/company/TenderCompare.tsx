"use client";
import styles from "./TenderLoop.module.css";
import compareStyles from "./TenderIntelligence.module.css";
import {PHASES,tenderLocation,tenderMapSites,worksiteSummary} from "./tender-loop-view";
import {classifyTenderValue,positivePln,valueBasisLabel,VALUE_KIND_LABELS,type StoredValueThresholds} from "../../lib/tenders/value";
import {classifyPlannedValue} from "../../lib/tenders/planned-value";
import TenderDeadlineBadge from "./TenderDeadlineBadge";
import {formatTenderDeadline} from "../../lib/tenders/offer-review";
import {useState,type ReactNode} from "react";
import {readQualificationMatrix,type MatrixField} from "../../lib/tenders/qualification-matrix";
import {compareState,compareText,compareInstant,compareAmount,compareWadium,compareWorksite,compareRequirement,compareSource,type ComparableValue,type CompareCandidate as Candidate} from "./tender-compare-values";
type Profile={center_lat:number|null;center_lon:number|null;radius_km:number}&StoredValueThresholds;
const date=formatTenderDeadline;
const money=(n:number)=>new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:2}).format(n);
function link(url:string|null|undefined,label:string){try{const u=new URL(url??"");return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password?<a href={u.href} target="_blank" rel="noopener noreferrer">{label} ↗</a>:null;}catch{return null;}}
function amount(row:Candidate,profile:Profile){
 const tier=classifyTenderValue(row,profile),n=positivePln(row.value_pln);
 if(tier&&n!==null)return <><strong>{tier} · {money(n)} {valueBasisLabel(row.value_basis)}</strong><small>{row.value_kind&&VALUE_KIND_LABELS[row.value_kind]}</small>{link(row.value_source_url,"Źródło wartości")}</>;
 const planned=classifyPlannedValue(row,profile),p=positivePln(row.planned_value_pln);
 if(planned&&p!==null)return <><strong>~{planned} · {money(p)} netto</strong><small>Orientacyjnie z planu, nie budżet ani oferta</small>{link(row.planned_value_source_url,"Źródło planu")}</>;
 return "Nie ustalono";
}
const comparisonLabel={same:"Zgodne zapisane dane",different:"Różne",incomplete:"Niepełne",incomparable:"Inna podstawa"} as const;
function requirement(row:Candidate,key:MatrixField){
 const item=readQualificationMatrix(row.formal_checklist).rows[key];return item.requirement&&item.source?<>{item.requirement}<small>Źródło: {item.source}</small></>:"Nie ustalono";
}
function worksite(row:Candidate,profile:Profile){
 const summary=worksiteSummary(row),sites=tenderMapSites(row);
 return <>{summary?sites.map(p=>p.label).join(" · ")||"Nie ustalono":row.work_location||"Nie ustalono"}<small>{tenderLocation(row,profile).label}</small>{summary&&!summary.complete&&<small>Niepełny zestaw miejsc robót</small>}</>;
}
export default function TenderCompare({rows,profile,now,onOpen,onReset}:{rows:readonly Candidate[];profile:Profile;now:number;onOpen:(id:string)=>void;onReset:()=>void}){
 const [pair,setPair]=useState<string[]|null>(null),[differences,setDifferences]=useState(false);
 if(rows.length<1)return null;
 const pairRows=pair?.map(id=>rows.find(r=>r.id===id)).filter((r):r is Candidate=>!!r),shown=rows.length===3&&pairRows?.length===2?pairRows:rows;
 const fields:{label:string;value:(row:Candidate)=>ReactNode;key:(row:Candidate)=>ComparableValue}[]=[
  {label:"Etap",value:row=><span className={styles.chip} data-phase={row.status}>{PHASES[row.status]}</span>,key:row=>compareText(row.status,"phase")},
  {label:"Termin ofert",value:row=><>{date(row.offer_deadline)}<TenderDeadlineBadge date={row.offer_deadline} now={now} status={row.status} small/></>,key:row=>compareInstant(row.offer_deadline)},
  {label:"Termin pytań",value:row=>date(row.questions_deadline),key:row=>compareInstant(row.questions_deadline)},
  {label:"Wizja lokalna",value:row=>date(row.site_visit_at),key:row=>compareInstant(row.site_visit_at)},
  {label:"Miejsce robót",value:row=>worksite(row,profile),key:compareWorksite},
  {label:"Wartość",value:row=>amount(row,profile),key:compareAmount},
  {label:"Wadium",value:row=>{const n=positivePln(row.wadium);return n!==null?money(n):row.wadium===0||row.wadium==="0"?"0 zł · zapisane, nie dowód braku":"Nie ustalono";},key:compareWadium},
  {label:"Referencje",value:row=>requirement(row,"references"),key:row=>compareRequirement(row,"references")},
  {label:"Uprawnienia",value:row=>requirement(row,"permissions"),key:row=>compareRequirement(row,"permissions")},
  {label:"Zamawiający",value:row=>row.buyer||"Nie ustalono",key:row=>compareText(row.buyer,"buyer")},
  {label:"Numer",value:row=>row.reference||"Nie ustalono",key:row=>compareText(row.reference,"reference")},
  {label:"Źródło",value:row=>link(row.procedure_url??row.source_url,row.source?.toUpperCase()||"Postępowanie")||"Nie ustalono",key:compareSource},
 ];
 const annotated=fields.map(f=>({...f,state:compareState(shown.map(f.key))})),visible=differences?annotated.filter(f=>f.state!=="same"):annotated;
 const pairs=rows.length===3?[[rows[0],rows[1]],[rows[0],rows[2]],[rows[1],rows[2]]]:[];
 const slot=(r:Candidate)=>String.fromCharCode(65+rows.findIndex(x=>x.id===r.id));
 return <section className={`${styles.panel} ${styles.stack}`} aria-label="Porównanie postępowań">
  <div className={styles.toolbar}><h3>Porównanie postępowań ({rows.length}/3)</h3><button type="button" className={styles.button} onClick={()=>{setPair(null);setDifferences(false);onReset();}}>Wyczyść wybór</button></div>
  {rows.length===1?<p className={styles.notice}>Wybierz kolejne postępowanie, aby porównać warunki obok siebie.</p>:<>
   <div className={compareStyles.compareTools}>{pairs.length>0&&<div className={styles.actions} role="group" aria-label="Wybór porównywanej pary"><button type="button" className={styles.button} aria-pressed={shown.length===3} onClick={()=>setPair(null)}>Wszystkie 3</button>{pairs.map(p=><button type="button" key={p.map(x=>x.id).join(":")} className={styles.button} aria-label={"Porównaj "+slot(p[0])+" i "+slot(p[1])+": "+p[0].title+" oraz "+p[1].title} aria-pressed={shown.length===2&&shown.every((x,i)=>x.id===p[i].id)} onClick={()=>setPair(p.map(x=>x.id))}>{slot(p[0])} + {slot(p[1])}</button>)}</div>}
   <label className={compareStyles.compareCheck}><input type="checkbox" checked={differences} onChange={e=>setDifferences(e.target.checked)}/> Różnice i braki ({annotated.filter(f=>f.state!=="same").length}/{annotated.length})</label><small>Dane z bieżącej strony, nie ranking. Identyczne zapisane wartości można ukryć; braki i różne podstawy pozostają widoczne. Zmiana filtrów lub strony czyści wybór.{shown.length===3?" Na wąskim ekranie wybierz parę obok siebie.":""}</small></div>
   <div className={compareStyles.compareScroll} data-compare-count={shown.length} tabIndex={0} role="region" aria-label="Porównanie wybranych postępowań">
   <table lang="pl" role="table" className={compareStyles.compareTable}><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Kryterium</th>{shown.map(row=><th key={row.id} scope="col" role="columnheader"><button type="button" className={styles.button} onClick={()=>onOpen(row.id)}><b>{slot(row)}.</b> {row.title} ↗</button></th>)}</tr></thead><tbody role="rowgroup">{visible.map(field=><tr key={field.label} role="row" data-comparison={field.state}><th scope="row" role="rowheader">{field.label}{field.state!=="same"&&<small>{comparisonLabel[field.state]}</small>}</th>{shown.map(row=><td key={row.id} role="cell">{field.value(row)}</td>)}</tr>)}</tbody></table>
   {!visible.length&&<p className={styles.notice}>Zapisane porównywalne pola są jednakowe.</p>}
  </div></>}
 </section>;
}
