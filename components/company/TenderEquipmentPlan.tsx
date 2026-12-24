"use client";
import {useState} from "react";
import {calculateEquipmentPlan, equipmentModeLabels, equipmentPlanMatches, MAX_EQUIPMENT_GROUPS,type EquipmentGroup,type EquipmentPartMode,type EquipmentPlan} from "@/lib/tenders/equipment-plan";
import type {EstimateRow} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
type DraftGroup=Omit<EquipmentGroup,"count"|"periods"|"rate"|"operatorMode"|"operatorCost"|"fuelMode"|"fuelCost">&{count:number|null;periods:number|null;rate:number|null;operatorMode:EquipmentPartMode|"";operatorCost:number|null;fuelMode:EquipmentPartMode|"";fuelCost:number|null};
const empty=():DraftGroup=>({label:"",count:null,periodUnit:"hour",periods:null,rate:null,operatorMode:"",operatorCost:null,fuelMode:"",fuelCost:null,source:""});
const pln=(n:number)=>n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
const numeric=(e:React.ChangeEvent<HTMLInputElement>)=>e.target.value===""?null:e.target.valueAsNumber;
type Props={row:EstimateRow;onApply:(plan:EquipmentPlan,unitCost:number)=>void;onRemove:()=>void};
export default function TenderEquipmentPlan({row,onApply,onRemove}:Props){
 const [groups,setGroups]=useState<DraftGroup[]>(()=>row.equipment_plan?.groups??[empty()]);
 const [mobilization,setMobilization]=useState<number|null>(row.equipment_plan?.mobilization??null);
 const [note,setNote]=useState(row.equipment_plan?.mobilizationNote??"");
 const [reviewed,setReviewed]=useState(false);
 const [expanded,setExpanded]=useState(false);
 const candidate={version:1,quantity:row.quantity,unit:row.unit.trim(),groups,mobilization,mobilizationNote:note,reviewed:true};
 const calc=calculateEquipmentPlan(candidate),applied=row.equipment_plan,stale=!!applied&&!equipmentPlanMatches(applied,row.quantity,row.unit.trim(),row.equipment);
 const update=(i:number,patch:Partial<DraftGroup>)=>{setGroups(prev=>prev.map((g,n)=>n===i?{...g,...patch}:g));setReviewed(false);};
 return <details className={`${s.editor} ${s.equipmentEditor}`} open={stale||expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
  <summary><strong>Kalkulator sprzętu i najmu</strong>{applied?stale?" · przelicz po zmianie obmiaru":" · zapisany w pozycji":""}</summary>
  <p className={base.muted}>Podaj rzeczywisty czas rozliczany przez dostawcę, ceny netto i źródła. Kalkulator rozlicza całą pozycję ({row.quantity.toLocaleString("pl-PL")} {row.unit||"j.m."}) i zastępuje, nie dodaje pola „Sprzęt”.</p>
  {stale&&<p role="alert" className={s.pendingNotice}>Obmiar lub jednostka się zmieniły. Przelicz kalkulację przed zapisaniem pozycji albo odłącz plan i potwierdź ręczną stawkę.</p>}
  {groups.map((g,i)=><fieldset key={i}><legend>Grupa sprzętu {i+1}</legend><div className={s.grid}>
   <label className={base.field}>Nazwa sprzętu<input value={g.label} maxLength={100} onChange={e=>update(i,{label:e.target.value})}/></label>
   <label className={base.field}>Liczba maszyn<input type="number" min="1" max="1000" step="1" value={g.count??""} onChange={e=>update(i,{count:numeric(e)})}/></label>
   <label className={base.field}>Rozliczenie najmu<select value={g.periodUnit} onChange={e=>update(i,{periodUnit:e.target.value as "hour"|"day"})}><option value="hour">Godziny</option><option value="day">Dni</option></select></label>
   <label className={base.field}>{g.periodUnit==="hour"?"Godziny na maszynę":"Dni na maszynę"}<input type="number" min="0.001" step="0.001" value={g.periods??""} onChange={e=>update(i,{periods:numeric(e)})}/></label>
   <label className={base.field}>Stawka netto / {g.periodUnit==="hour"?"h":"dzień"}<input type="number" min="0" step="0.01" value={g.rate??""} onChange={e=>update(i,{rate:numeric(e)})}/></label>
   {(["operator","fuel"] as const).map(part=>{const key=part==="operator"?"operatorMode":"fuelMode",cost=part==="operator"?"operatorCost":"fuelCost",name=part==="operator"?"Operator":"Paliwo / energia";return <div className={s.equipmentPart} key={part}><label className={base.field}>{name}<select aria-label={`${name} – grupa ${i+1}`} value={g[key]} onChange={e=>{const mode=e.target.value as DraftGroup[typeof key];update(i,{[key]:mode,[cost]:mode==="separate"?null:0});}}><option value="">Wybierz sposób rozliczenia</option>{Object.entries(equipmentModeLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>{g[key]==="separate"&&<label className={base.field}>{name} · łączny koszt netto grupy<input type="number" min="0.01" step="0.01" value={g[cost]??""} onChange={e=>update(i,{[cost]:numeric(e)})}/></label>}</div>;})}
   <label className={`${base.field} ${s.equipmentSource}`}>Źródło stawki i osobnego kosztu / numer innej pozycji<input value={g.source} maxLength={300} onChange={e=>update(i,{source:e.target.value})}/></label>
  </div>{groups.length>1&&<button type="button" className={base.button} onClick={()=>{setGroups(prev=>prev.filter((_,n)=>n!==i));setReviewed(false);}}>Usuń grupę {i+1}</button>}</fieldset>)}
  <button type="button" className={base.button} disabled={groups.length>=MAX_EQUIPMENT_GROUPS} onClick={()=>{setGroups(prev=>[...prev,empty()]);setReviewed(false);}}>Dodaj grupę sprzętu</button>
  <div className={s.grid}><label className={base.field}>Mobilizacja / demobilizacja łącznie netto<input type="number" min="0" step="0.01" value={mobilization??""} onChange={e=>{setMobilization(numeric(e));setReviewed(false);}}/></label><label className={base.field}>Źródło mobilizacji lub powód 0 zł<input value={note} maxLength={300} onChange={e=>{setNote(e.target.value);setReviewed(false);}}/></label></div>
  {calc?<div className={`${s.grid} ${s.equipmentResults}`} aria-label="Wynik kalkulacji sprzętu">{([["Najem",calc.rental],["Operator zewnętrzny",calc.operator],["Paliwo osobno",calc.fuel],["Mobilizacja",calc.mobilization],["Razem netto",calc.total],["Sprzęt / j.m.",calc.unitCost]] as const).map(([name,value])=><div key={name} className={s.costTile} data-cost="equipment"><small>{name}</small><strong>{name==="Sprzęt / j.m."?value.toLocaleString("pl-PL",{maximumFractionDigits:6})+" zł":pln(value)}</strong></div>)}</div>:<p className={base.muted}>Uzupełnij wszystkie pola i sposób rozliczania, również jawne 0 zł mobilizacji.</p>}
  <p className={base.notice}>Jeśli operator jest już w r-g (np. własna ekipa za stawkę 30 zł), wybierz „Ujęto osobno”. Mobilizację licz raz dla danego sprzętu w odpowiedniej pozycji; nie powtarzaj jej w innych wierszach. Pompa i igłofiltry mogą być alternatywą, nie sumuj obu metod bez uzasadnienia.</p>
  <label className={s.confirmCosts}><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> Potwierdzam stawki, rozłączność kosztów i mobilizację. Kwota zastąpi sprzęt w tej pozycji.</label>
  <div className={base.actions}><button type="button" className={base.primary} disabled={!calc||!reviewed} onClick={()=>{if(calc&&reviewed){onApply(candidate as EquipmentPlan,calc.unitCost);setReviewed(false);}}}>Zastosuj kalkulację sprzętu</button>{applied&&<button type="button" className={base.button} onClick={()=>{onRemove();setReviewed(false);}}>Odłącz plan (zweryfikuj cenę ręcznie)</button>}</div>
  <p className={base.muted}>Zmiany w kalkulatorze pozostają podglądem do użycia przycisku „Zastosuj”. Zapis kosztorysu to odrębna czynność.</p>
 </details>;
}
