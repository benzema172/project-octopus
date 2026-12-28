"use client";
import {useState} from "react";
import {compareSubcontractPackage,localWarsawDate,snapshotSubScope,SUB_COSTS,SUB_LABELS,SUB_PACKAGE_LIMIT,SUB_OFFER_LIMIT,SUB_SCOPE_LIMIT,validSubcontractOffer,validSubcontractPackages,type SubcontractOffer,type SubcontractPackage,type SubCost,type SubCostPart} from "@/lib/tenders/subcontractor-comparison";
import type {EstimateInput,EstimateResult} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
const pln=(v:number|null)=>v===null?"Nieustalone":v.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
const modes={included:"W cenie oferty",separate:"Osobno – dolicz netto",not_applicable:"Nie dotyczy (uzasadnij)",unknown:"Nieustalone"} as const;
const empty=():SubcontractOffer=>({id:crypto.randomUUID(),bidder:"",source:"",amount:0,priceType:"net",vat:null,expires:null,coverage:"unknown",scopeNote:"",parts:Object.fromEntries(SUB_COSTS.map(k=>[k,{mode:"unknown",net:0,note:""}])) as SubcontractOffer["parts"],reviewed:false});
function OfferEditor({offer,onSave,onCancel}:{offer:SubcontractOffer;onSave:(o:SubcontractOffer)=>boolean;onCancel:()=>void}){
 const [o,setO]=useState(offer),[error,setError]=useState("");
 const update=(patch:Partial<SubcontractOffer>)=>{setO(p=>({...p,...patch,reviewed:false}));setError("");};
 const part=(k:SubCost,patch:Partial<SubCostPart>)=>{setO(p=>({...p,reviewed:false,parts:{...p.parts,[k]:{...p.parts[k],...patch}}}));setError("");};
 return <div className={s.editor} aria-label="Edytor oferty podwykonawcy"><h4>Oferta podwykonawcy</h4>
  <div className={s.grid}>
   <label className={base.field}>Firma<input maxLength={150} value={o.bidder} onChange={e=>update({bidder:e.target.value})}/></label>
   <label className={base.field}>Źródło / numer i data oferty<input maxLength={300} value={o.source} onChange={e=>update({source:e.target.value})}/></label>
   <label className={base.field}>Kwota oferty (PLN)<input type="number" min="0.01" step="0.01" value={Number.isFinite(o.amount)?o.amount:""} onChange={e=>update({amount:e.target.valueAsNumber})}/></label>
   <label className={base.field}>Rodzaj ceny<select value={o.priceType} onChange={e=>update({priceType:e.target.value as SubcontractOffer["priceType"]})}><option value="net">Netto</option><option value="gross">Brutto</option></select></label>
   {o.priceType==="gross"&&<label className={base.field}>Stawka VAT z oferty<select value={o.vat??""} onChange={e=>update({vat:e.target.value===""?null:Number(e.target.value)})}><option value="">Nieustalona</option>{[0,5,8,23].map(n=><option key={n} value={n}>{n}%</option>)}</select></label>}
   <label className={base.field}>Oferta ważna do (nieznana = puste)<input type="date" value={o.expires??""} onChange={e=>update({expires:e.target.value||null})}/></label>
   <label className={base.field}>Zgodność z całym pakietem po doliczeniu kosztów<select value={o.coverage} onChange={e=>update({coverage:e.target.value as SubcontractOffer["coverage"]})}><option value="unknown">Nieustalona</option><option value="partial">Częściowa</option><option value="full">Pełna – potwierdzona</option></select></label>
   <label className={base.field}>Zakres, wyłączenia, założenia<textarea maxLength={600} value={o.scopeNote} onChange={e=>update({scopeNote:e.target.value})}/></label>
  </div>
  {SUB_COSTS.map(k=><fieldset key={k}><legend>{SUB_LABELS[k]}</legend><div className={s.grid}>
   <label className={base.field}>Sposób rozliczenia<select aria-label={SUB_LABELS[k]+" – sposób rozliczenia"} value={o.parts[k].mode} onChange={e=>part(k,{mode:e.target.value as SubCostPart["mode"],net:0})}>{Object.entries(modes).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
   {o.parts[k].mode==="separate"&&<label className={base.field}>Dodatkowy koszt netto (cały pakiet)<input type="number" min="0.01" step="0.01" value={Number.isFinite(o.parts[k].net)?o.parts[k].net:""} onChange={e=>part(k,{net:e.target.valueAsNumber})}/></label>}
   <label className={base.field}>Źródło / uzasadnienie<textarea rows={2} maxLength={300} value={o.parts[k].note} onChange={e=>part(k,{note:e.target.value})}/></label>
  </div></fieldset>)}
  <label className={s.confirmCosts}><input type="checkbox" checked={o.reviewed} onChange={e=>setO({...o,reviewed:e.target.checked})}/> Potwierdzam zgodność zakresu, brak podwójnego liczenia i źródła dopłat. Braki pozostają do weryfikacji.</label>
  {error&&<p role="alert" className={s.pendingNotice}>{error}</p>}
  <div className={base.actions}><button type="button" className={base.primary} disabled={!validSubcontractOffer(o)} onClick={()=>{if(!onSave({...o,bidder:o.bidder.trim(),source:o.source.trim()}))setError("Nie zapisano: powtórzona firma i numer oferty lub przekroczony limit.");}}>Dodaj do porównania</button><button type="button" className={base.button} onClick={onCancel}>Anuluj</button></div>
 </div>;
}
type Props={input:EstimateInput;result:EstimateResult;editable:boolean;onChange:(packages:SubcontractPackage[])=>void};
export default function TenderSubcontractComparison({input,result,editable,onChange}:Props){
 const list=input.subcontractor_comparisons??[];
 const [open,setOpen]=useState(false),[name,setName]=useState(""),[selected,setSelected]=useState<string[]>([]),[editing,setEditing]=useState<{packageId:string;offer:SubcontractOffer}|null>(null),[filter,setFilter]=useState("");
 const current=input.rows.filter(r=>r.applies_to.includes("full")&&Number.isFinite(r.quantity)&&r.quantity>0);
 const scoped=current.filter(r=>selected.includes(r.id));
 const validNew=!!name.trim()&&scoped.length>0&&scoped.length===selected.length&&list.length<SUB_PACKAGE_LIMIT;
 function change(next:SubcontractPackage[]){if(!validSubcontractPackages(next))return false;onChange(next);return true;}
 return <details className={s.editor} open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><strong>Porównanie ofert podwykonawców</strong> · {list.length} pakietów</summary>
  <p className={base.muted}>Porównuj te same pozycje FULL i ceny netto wraz z jawnymi dopłatami. Oferty częściowe, z nieustaloną ważnością, zakresem lub VAT pozostają widoczne bez rankingu. Niczego nie zamawiamy i nie zmieniamy kosztorysu automatycznie.</p>
  {editable&&list.length<SUB_PACKAGE_LIMIT&&<div className={s.editor}><h4>Nowy pakiet robót</h4>
   <label className={base.field}>Nazwa pakietu<input maxLength={150} value={name} onChange={e=>setName(e.target.value)}/></label>
   <label className={base.field}>Filtr pozycji FULL<input value={filter} onChange={e=>setFilter(e.target.value)}/></label>
   <div className={s.wrap} role="region" aria-label="Wybór pozycji pełnego zakresu" tabIndex={0}><table className={s.table}><thead><tr><th>Wybierz</th><th>Pozycja</th><th>Obmiar</th></tr></thead><tbody>{current.filter(r=>(r.label+" "+(r.reference??"")).toLocaleLowerCase("pl-PL").includes(filter.toLocaleLowerCase("pl-PL"))).slice(0,100).map(r=><tr key={r.id}><td><label className={s.tableCheckTarget}><input aria-label={"Wybierz "+r.label} type="checkbox" disabled={!selected.includes(r.id)&&selected.length>=SUB_SCOPE_LIMIT} checked={selected.includes(r.id)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,r.id]:prev.filter(x=>x!==r.id))}/></label></td><th scope="row">{r.label}{r.reference&&<small>{r.reference}</small>}</th><td>{r.quantity} {r.unit}</td></tr>)}</tbody></table></div>
   <p className={base.muted}>Wybierasz {selected.length}/{SUB_SCOPE_LIMIT}. Pokazano maksymalnie 100 dopasowań; użyj filtra dla innych pozycji.</p>
   <button type="button" className={base.primary} disabled={!validNew} onClick={()=>{if(validNew&&change([...list,{id:crypto.randomUUID(),name:name.trim(),scope:scoped.map(snapshotSubScope),offers:[]}])){setName("");setSelected([]);setFilter("");}}}>Utwórz pakiet porównawczy</button>
  </div>}
  {list.map(p=>{const c=compareSubcontractPackage(p,input.rows,result,localWarsawDate());return <article key={p.id} className={s.editor}>
   <h4>{p.name}</h4><p className={base.muted}>Zakres zapisany: {p.scope.map(r=>r.label+" · "+r.quantity+" "+r.unit).join("; ")}</p>
   {c.stale&&<p role="alert" className={s.pendingNotice}>Zakres różni się od bieżącego kosztorysu. Utwórz nowy pakiet; nie przenosimy automatycznie starych ofert.</p>}
   {c.overlap&&<p className={base.notice}>Możliwe dublowanie pozycji – bez porównania do własnego kosztu do czasu rozstrzygnięcia.</p>}
   <div className={s.grid}><div className={s.costTile}><small>Własny koszt wskazanych pozycji FULL</small><strong>{pln(c.baseline)}</strong></div><div className={s.costTile}><small>Najniższa porównywalna oferta z dopłatami</small><strong>{pln(c.lowest)}</strong></div></div>
   {c.offers.map(x=><div key={x.offer.id} className={s.editor}><h5>{x.offer.bidder} {x.lowest?"· najniższa porównywalna":""}</h5><p className={base.muted}>{x.offer.source} · ważna do {x.offer.expires??"nieustalone"} · {x.offer.scopeNote}</p>
    <div className={s.grid}><div className={s.costTile}><small>Oferta netto</small><strong>{pln(x.baseNet)}</strong></div><div className={s.costTile}><small>Dopłaty netto</small><strong>{pln(x.extraNet)}</strong></div><div className={s.costTile}><small>Łącznie netto (wg wpisanych danych)</small><strong>{pln(x.totalNet)}</strong></div><div className={s.costTile}><small>Różnica wobec własnych pozycji</small><strong>{pln(x.delta)}</strong></div></div>
    <ul>{SUB_COSTS.map(k=><li key={k}>{SUB_LABELS[k]}: {modes[x.offer.parts[k].mode]} {x.offer.parts[k].mode==="separate"?pln(x.offer.parts[k].net):""} {x.offer.parts[k].note}</li>)}</ul>
    {!x.comparable&&<p className={base.notice}>Bez rankingu: {c.stale?"zmieniony zakres. ":""}{x.reasons.join(" ")}</p>}
    {editable&&<div className={base.actions}><button type="button" className={base.button} disabled={!!editing} onClick={()=>setEditing({packageId:p.id,offer:x.offer})}>Edytuj ofertę</button><button type="button" className={base.button} disabled={!!editing} onClick={()=>{if(window.confirm("Usuń tę ofertę z porównania?"))change(list.map(g=>g.id===p.id?{...g,offers:g.offers.filter(o=>o.id!==x.offer.id)}:g));}}>Usuń ofertę</button></div>}
   </div>)}
   {editable&&<div className={base.actions}><button type="button" className={base.button} disabled={!!editing||p.offers.length>=SUB_OFFER_LIMIT||c.stale} onClick={()=>setEditing({packageId:p.id,offer:empty()})}>Dodaj ofertę podwykonawcy</button><button type="button" className={base.button} disabled={!!editing} onClick={()=>{if(window.confirm("Usuń cały pakiet z porównania?"))change(list.filter(g=>g.id!==p.id));}}>Usuń pakiet</button></div>}
   {editable&&editing?.packageId===p.id&&<OfferEditor key={editing.offer.id} offer={editing.offer} onSave={o=>{const next=list.map(g=>g.id===p.id?{...g,offers:g.offers.some(x=>x.id===o.id)?g.offers.map(x=>x.id===o.id?o:x):[...g.offers,o]}:g);if(!change(next))return false;setEditing(null);return true;}} onCancel={()=>setEditing(null)}/>}
  </article>;})}
  <p className={base.muted}>Porównania zapisują się w kolejnej rewizji kosztorysu po użyciu zwykłego przycisku zapisu. Nie zmieniają sum i nie stanowią decyzji o zleceniu.</p>
 </details>;
}
