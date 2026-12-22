"use client";
import {useEffect,useMemo,useState} from "react";
import {calculateEstimates,exportEstimateCsv,type EstimateInput,type EstimateRow,type EstimateVariant} from "@/lib/tenders/estimates";
import {parseScopeCsv,scopeTemplateHeader} from "@/lib/tenders/scope-import";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import { reviewEarthworks } from "@/lib/tenders/earthwork-review";

const V=[["boq","Według przedmiaru"],["design","Według projektu"],["full","Pełny zakres"]] as const;
const S={boq:"Przedmiar",design:"Projekt",added:"Uzupełnienie"};
const COST=[["material","Materiał (zł)"],["labor_hours","Robocizna (r-g)"],["equipment","Sprzęt (zł)"],["transport","Transport (zł)"],["disposal","Wywóz i utylizacja (zł)"],["other","Inne (zł)"]] as const;
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
const display=(n:number|null|undefined)=>n==null?"Brak wyceny":money.format(n);
type Props={workspaceId:string;tenderId:string;canWrite:boolean;onSaved?:(revision:number)=>void};

export default function TenderEstimate({workspaceId,tenderId,canWrite,onSaved}:Props){
  const [draft,setDraft]=useState<EstimateInput|null>(null);
  const [saved,setSaved]=useState<EstimateInput|null>(null);
  const [prior,setPrior]=useState<EstimateInput|null>(null);
  const [row,setRow]=useState<EstimateRow|null>(null);
  const [scope,setScope]=useState("");
  const [scopeSource,setScopeSource]=useState<""|"boq"|"design">("");
  const [preview,setPreview]=useState<ReturnType<typeof parseScopeCsv>|null>(null);
  const [importIndex,setImportIndex]=useState<number|null>(null);
  const [acceptCosts,setAcceptCosts]=useState(false);
  const [tab,setTab]=useState<EstimateVariant>("full");
  const [reload,setReload]=useState(0);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [conflict,setConflict]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const endpoint="/api/company/tenders";
  const query=new URLSearchParams({workspaceId,tenderId}).toString();
  const dirty=draft!==saved;
  useEffect(()=>{
    const controller=new AbortController();
    fetch(`${endpoint}?${query}&format=estimate`,{signal:controller.signal,cache:"no-store"}).then(async response=>{
      const data=await response.json();
      if(!response.ok||!("estimates" in data)) throw new Error(data.error||"Nie udało się odczytać kosztorysu.");
      if(controller.signal.aborted)return;
      const snapshot:EstimateInput=data.estimates??{rows:[],overhead:0,profit:0,labor_rate:30,revision:0};
      setSaved(snapshot);setDraft(snapshot);setPrior(data.previousEstimate??null);setConflict(false);
    }).catch((e:unknown)=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Błąd odczytu.");})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[query,reload]);
  const result=useMemo(()=>draft?calculateEstimates(draft):null,[draft]);
  const priorResult=useMemo(()=>prior?calculateEstimates(prior):null,[prior]);
  const earthReview=useMemo(()=>reviewEarthworks(draft?.rows??[]),[draft]);
  const view=result?.variants[tab];
  const rows=draft?.rows.filter(item=>item.applies_to.includes(tab))??[];
  const lineCosts=new Map(view?.rows.map(line=>[line.row.id,line.lineCost]));
  const baseline=priorResult?.variants[tab].total;
  const delta=view?.total!=null&&baseline!=null?view.total-baseline:null;
  async function save(){
    if(!draft||!dirty||saving||conflict||row||!canWrite)return;
    setSaving(true);setError("");setNotice("");
    let revision:number|undefined;
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({workspaceId,tenderId,action:"saveEstimate",estimate:draft})});
      const data=await response.json();
      if(response.status===409){setConflict(true);throw new Error(data.error||"Konflikt wersji. Pobierz robocze CSV przed ponownym wczytaniem.");}
      if(!response.ok)throw new Error(data.error||"Nie udało się zapisać.");
      if(!Number.isSafeInteger(data.revision)){setConflict(true);throw new Error("Serwer nie zwrócił rewizji. Wczytaj zapisaną wersję.");}
      revision=data.revision;
      const next={...draft,revision};
      setPrior(saved&&(saved.revision??0)>0?saved:null);setSaved(next);setDraft(next);setNotice("Kosztorys zapisany.");
    }catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");}
    finally{setSaving(false);}
    if(revision!==undefined)onSaved?.(revision);
  }
  function csv(){
    if(!draft||!rows.length)return;
    const url=URL.createObjectURL(new Blob([exportEstimateCsv(draft,tab)],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download=`TenderLoop-${tab}-${dirty?"roboczy":"zapisany"}.csv`;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section className={`${base.shell} ${base.panel}`} aria-label="Kosztorys przetargu" aria-busy={loading||saving}>
    <div className={base.toolbar}><div><h2>Kosztorys</h2><p className={base.muted}>Trzy warianty, jedna lista pozycji. Ceny wpisujesz samodzielnie w PLN netto.</p></div>
      <div className={base.actions}>
        <button type="button" className={base.button} disabled={loading||saving} onClick={()=>{if((dirty||row)&&!window.confirm("Odrzucić niezapisane zmiany?"))return;setLoading(true);setRow(null);setImportIndex(null);setAcceptCosts(false);setError("");setNotice("");setReload(n=>n+1);}}>Wczytaj ponownie</button>
        {canWrite&&<button type="button" className={base.primary} disabled={loading||saving||!dirty||!!row||conflict} onClick={save}>Zapisz kosztorys</button>}
      </div>
    </div>
    {error&&<p className={base.alert} role="alert">{error}{conflict&&" Niezapisane pozycje możesz pobrać w CSV."}</p>}
    {notice&&<p className={base.notice} role="status">{notice}</p>}
    {loading&&<p role="status">Wczytywanie kosztorysu…</p>}
    {!loading&&draft&&<><div className={s.grid}>{([["labor_rate","Stawka robocizny (zł/r-g)"],["overhead","Narzut (%)"],["profit","Zysk (%)"]] as const).map(([k,label])=><label key={k} className={base.field}>{label}<input type="number" step="any" min={0} value={draft[k]} disabled={!canWrite||saving} onChange={event=>{const n=Number(event.target.value);if(Number.isFinite(n)&&n>=0)setDraft({...draft,[k]:n});}}/></label>)}</div>
    <p className={base.muted}>Narzut od kosztu bezpośredniego, zysk od kosztu bezpośredniego powiększonego o narzut.</p>
    <div className={s.grid} role="group" aria-label="Wariant kosztorysu">{V.map(([key,label])=><button type="button" key={key} className={s.variant} aria-pressed={tab===key} onClick={()=>setTab(key)}><strong>{label}</strong> <small>{draft.rows.filter(item=>item.applies_to.includes(key)).length} poz.</small></button>)}</div>
    {view&&<><div className={base.summary}>{([["Koszt bezpośredni",view.directCost],["Narzut",view.overheadAmount],["Zysk",view.profitAmount],["Suma netto",view.total]] as const).map(([label,n])=><div key={label}><small>{label}</small><strong>{display(n)}</strong></div>)}</div>
      {(view.issues.length>0||view.rows.some(line=>line.lineCost===0))&&<div className={base.notice}><strong>{view.total==null?"Niepełny wariant":"Wycena wymaga sprawdzenia"}</strong>{view.total==null&&view.pricedSubtotal>0&&<p>Poprawnie wycenione pozycje: {display(view.pricedSubtotal)}. To nie jest suma wariantu.</p>}{view.rows.some(line=>line.lineCost===0)&&<p>Sprawdź, czy pozycje z kosztem 0 zł są zamierzone.</p>}{view.issues.length>0&&<ul>{view.issues.slice(0,8).map((issue,i)=><li key={i}>{issue.message}</li>)}{view.issues.length>8&&<li>Pełna lista w CSV.</li>}</ul>}</div>}
      {delta!=null&&<small>Zmiana względem rewizji {prior?.revision}: {delta>0?"+":""}{display(delta)}.</small>}</>}
    {tab==="full"&&earthReview.length>0&&<details className={s.editor}><summary>Kontrola kosztów prac ziemnych · {earthReview.filter(x=>!x.covered).length} bez wskazanej pozycji</summary>
      <p className={base.muted}>Podpowiedzi opierają się na nazwach, uwagach i kosztach pozycji. Nie zmieniają wyceny ani nie orzekają, czy dana robota jest obowiązkowa.</p>
      <ul>{earthReview.map(x=><li key={x.key}><strong>{x.label}:</strong> {x.covered?"Znaleziono wzmiankę; potwierdź zakres.":"Nie rozpoznano; sprawdź dokumentację."} {x.guidance}</li>)}</ul>
    </details>}
    <div className={base.toolbar}><div className={base.actions}>
      {canWrite&&<button type="button" className={base.button} disabled={!!row||saving} onClick={()=>{const source=tab==="full"?"added":tab;setRow({id:crypto.randomUUID(),label:"",unit:"",quantity:0,source,applies_to:[tab],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0});}}>Dodaj pozycję</button>}
      <button type="button" className={base.button} disabled={!rows.length} onClick={csv}>Pobierz CSV do Excela</button>
      {(saved?.revision??0)>0&&<a className={base.button} href={`${endpoint}?${query}&format=xlsx`} download>Pobierz XLSX (zapisana wersja)</a>}</div><small>{dirty?"Niezapisane zmiany":saved?.revision?`Zapisana wersja: ${saved.revision}`:"Brak zapisanej wersji"}</small></div>
    {canWrite&&<details className={s.editor}><summary>Wklej zakres z CSV</summary>
      <p className={base.muted}>Wklej tekst CSV rozdzielany średnikami, z nagłówkiem <code>{scopeTemplateHeader}</code>. Import przenosi tylko zakres do edytora. Nie zakłada żadnej ceny.</p>
      <label className={base.field}>Źródło importu<select disabled={!!row||saving} value={scopeSource} onChange={event=>{setScopeSource(event.target.value as typeof scopeSource);setPreview(null);}}><option value="">Wybierz źródło</option><option value="boq">Przedmiar</option><option value="design">Projekt</option></select></label>
      <label className={base.field}>Treść CSV<textarea disabled={!!row||saving} value={scope} onChange={event=>{setScope(event.target.value);setPreview(null);}} /></label>
      <button type="button" className={base.button} disabled={!scopeSource||!scope.trim()||!!row||saving} onClick={()=>setPreview(parseScopeCsv(scope))}>Pokaż podgląd</button>
      {preview?.errors.length ? <ul role="alert">{preview.errors.map((message,i)=><li key={i}>{message}</li>)}</ul> : preview&&<><p>{preview.rows.length} pozycji do ręcznego uzupełnienia. Podgląd nie zmienia kosztorysu.</p>{preview.rows.map((item,i)=><div className={base.toolbar} key={i}><span>{item.label} · {item.quantity.toLocaleString("pl-PL")} {item.unit} · {item.reference}</span><button type="button" className={base.button} disabled={!scopeSource||!!row||saving} onClick={()=>{if(!scopeSource)return;setImportIndex(i);setAcceptCosts(false);setRow({...item,id:crypto.randomUUID(),source:scopeSource,applies_to:[scopeSource],material:0,labor_hours:0,equipment:0,transport:0,disposal:0,other:0});}}>Uzupełnij koszty pozycji</button></div>)}</>}
    </details>}
    {row&&canWrite&&<form className={s.editor} onSubmit={event=>{event.preventDefault();if(!row.label.trim()||!row.unit.trim()||!row.applies_to.length||(importIndex!==null&&!acceptCosts))return;const next={...row,label:row.label.trim(),unit:row.unit.trim()};setDraft({...draft,rows:draft.rows.some(item=>item.id===row.id)?draft.rows.map(item=>item.id===row.id?next:item):[...draft.rows,next]});if(!next.applies_to.includes(tab))setTab(V.find(([key])=>next.applies_to.includes(key))?.[0]??"full");if(importIndex!==null)setPreview(current=>current?{...current,rows:current.rows.filter((_,index)=>index!==importIndex)}:null);setImportIndex(null);setAcceptCosts(false);setRow(null);setNotice("");}}>
      <h3>Pozycja kosztorysu</h3><div className={base.grid}>
      {([["label","Nazwa"],["unit","Jednostka"],["reference","Odwołanie: pozycja, rysunek, strona"],["note","Uwagi"]] as const).map(([key,label])=><label className={base.field} key={key}>{label}<input required={key==="label"||key==="unit"} value={row[key]??""} onChange={e=>setRow({...row,[key]:e.target.value})}/></label>)}
      <label className={base.field}>Źródło<select value={row.source} onChange={e=>{const source=e.target.value as EstimateRow["source"];setRow({...row,source,applies_to:[source==="added"?"full":source]});}}>{Object.entries(S).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label className={base.field}>Ilość<input required type="number" min="0.000001" step="any" value={row.quantity} onChange={e=>setRow({...row,quantity:Number(e.target.value)})}/></label></div>
      <fieldset><legend>Uwzględnij w wariantach</legend>{V.map(([key,label])=><label key={key}><input type="checkbox" disabled={row.source==="added"&&key!=="full"} checked={row.applies_to.includes(key)} onChange={e=>setRow({...row,applies_to:e.target.checked?[...row.applies_to,key]:row.applies_to.filter(x=>x!==key)})}/> {label} </label>)}</fieldset>
      <fieldset><legend>Nakłady na jedną jednostkę pozycji</legend><div className={s.grid}>{COST.map(([k,label])=><label className={base.field} key={k}>{label}<input type="number" min="0" step="any" required value={row[k]} onChange={e=>{setAcceptCosts(false);setRow({...row,[k]:Number(e.target.value)});}}/></label>)}</div></fieldset>
      {importIndex!==null&&<label><input type="checkbox" checked={acceptCosts} onChange={event=>setAcceptCosts(event.target.checked)} /> Potwierdzam, że uzupełniłem koszty pozycji, a wpisane 0 jest zamierzone.</label>}
      <div className={base.actions}><button type="submit" className={base.primary} disabled={!row.applies_to.length||(importIndex!==null&&!acceptCosts)}>Zastosuj pozycję</button><button type="button" className={base.button} onClick={()=>{setRow(null);setImportIndex(null);setAcceptCosts(false);}}>Anuluj</button></div>
    </form>}
    {!rows.length?<p className={base.muted}>Nie ma pozycji w tym wariancie.</p>:<div className={s.wrap} tabIndex={0} role="region" aria-label="Pozycje wybranego wariantu"><table className={s.table}><thead><tr><th>Pozycja / odwołanie</th><th>Źródło</th><th>Ilość</th><th>Netto pozycji</th><th>Warianty</th>{canWrite&&<th>Akcje</th>}</tr></thead><tbody>{rows.map(item=><tr key={item.id}><th scope="row">{item.label}{(item.reference||item.note)&&<small>{[item.reference,item.note].filter(Boolean).join(" · ")}</small>}</th><td><span className={s[item.source]}>{S[item.source]}</span></td><td>{item.quantity.toLocaleString("pl-PL")} {item.unit}</td><td>{display(lineCosts.get(item.id))}</td><td>{V.filter(([k])=>item.applies_to.includes(k)).map(([,label])=>label).join(", ")}</td>{canWrite&&<td><div className={base.actions}><button type="button" className={base.button} disabled={!!row||saving} onClick={()=>setRow(item)} aria-label={`Edytuj: ${item.label}`}>Edytuj</button><button type="button" className={base.button} disabled={!!row||saving} aria-label={`Usuń: ${item.label}`} onClick={()=>{if(window.confirm("Usunąć pozycję ze wszystkich przypisanych wariantów?"))setDraft({...draft,rows:draft.rows.filter(x=>x.id!==item.id)});}}>Usuń</button></div></td>}</tr>)}</tbody></table></div>}
    </>}
  </section>;
}
