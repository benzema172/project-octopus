"use client";
import {useState} from "react";
import type { EstimateLine } from "@/lib/tenders/estimates";
import type {ScopeCheck,ScopeDecision} from "@/lib/tenders/scope-review";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";

function CheckEditor({check,priced,editable,onSave}:{check:ScopeCheck;priced:EstimateLine[];editable:boolean;onSave:(decision:ScopeDecision)=>void}){
  const [state,setState]=useState<ScopeDecision["state"]>(check.decision?.state??"included");
  const [note,setNote]=useState(check.decision?.note??"");
  const [selected,setSelected]=useState<string[]>(check.decision?.row_ids??[]);
  const [pick,setPick]=useState("");
  const options=priced.filter(x=>x.lineCost>0);
  const known=new Set(options.map(x=>x.row.id));
  const usable=selected.filter(id=>known.has(id));
  return <details className={s.scopeCheck}>
    <summary><span className={s.changeChip} data-kind={check.valid?"Dodano":"Usunięto"}>{check.valid?"Rozstrzygnięte":"Do decyzji"}</span> <strong>{check.label}</strong></summary>
    <p>{check.guidance}</p>
    {!editable?<p>{check.decision?check.decision.note:"Brak rozstrzygnięcia."}</p>:<>
      <label className={base.field}>Decyzja<select value={state} onChange={e=>setState(e.target.value as ScopeDecision["state"])}><option value="included">Ujęte w wycenie</option><option value="not_applicable">Nie dotyczy zakresu</option></select></label>
      {state==="included"&&<><label className={base.field}>Powiązana wyceniona pozycja<select value={pick} onChange={e=>setPick(e.target.value)}><option value="">Wybierz pozycję</option>{options.map(x=><option key={x.row.id} value={x.row.id}>{check.candidateIds.includes(x.row.id)?"Sugestia · ":""}{x.row.label} — {x.row.reference??x.row.id} ({x.lineCost.toLocaleString("pl-PL",{style:"currency",currency:"PLN"})})</option>)}</select></label>
      <button type="button" className={base.button} disabled={!pick||selected.includes(pick)||selected.length>=100} onClick={()=>{setSelected([...selected,pick]);setPick("");}}>Powiąż pozycję</button>
      {selected.map(id=><div className={base.toolbar} key={id}><span>{options.find(x=>x.row.id===id)?.row.label??"Pozycja nie ma już potwierdzonej ceny"}</span><button type="button" className={base.button} onClick={()=>setSelected(selected.filter(x=>x!==id))}>Usuń powiązanie</button></div>)}</>}
      <label className={base.field}>Uzasadnienie, dokument i sposób rozliczenia<textarea maxLength={1200} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <button type="button" className={base.primary} disabled={!note.trim()||(state==="included"&&(!usable.length||usable.length!==selected.length))} onClick={()=>onSave({state,note:note.trim(),row_ids:state==="included"?usable:[]})}>Zapisz rozstrzygnięcie</button>
    </>}
  </details>;
}
export default function TenderScopeReview({checks,priced,editable,onSave}:{checks:ScopeCheck[];priced:EstimateLine[];editable:boolean;onSave:(key:string,decision:ScopeDecision)=>void}){
  if(!checks.length)return null;
  const remaining=checks.filter(check=>!check.valid).length;
  return <details className={remaining?s.pendingNotice:s.editor} open={remaining>0}>
    <summary><strong>Kontrola kompletności kosztów · {remaining} z {checks.length} do sprawdzenia</strong></summary>
    <p>Wskazówki są oparte na zakresie robót. Samo słowo w opisie nie dowodzi ujęcia kosztu. Wskaż realnie wycenioną pozycję lub uzasadnij, dlaczego koszt nie dotyczy.</p>
    {checks.map(check=><CheckEditor key={check.key+JSON.stringify(check.decision)} check={check} priced={priced} editable={editable} onSave={decision=>onSave(check.key,decision)}/>)}
  </details>;
}
