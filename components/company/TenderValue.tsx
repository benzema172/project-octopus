"use client";

import {useContext,useEffect,useState,type FormEvent} from "react";
import {DraftFormContext} from "./tender-draft-context";
import styles from "./TenderLoop.module.css";
import valueStyles from "./TenderValue.module.css";
import {classifyTenderValue,parseTenderValue,parseValueThresholds,positivePln,VALUE_KIND_LABELS,valueBasisLabel,valueThresholds,VALUE_MAX_PLN,type StoredValueThresholds,type TenderValue,type ValueInput,type ValueThresholds} from "@/lib/tenders/value";

const currency=(n:unknown)=>{const amount=positivePln(n);return amount===null?"—":amount.toLocaleString("pl-PL",{style:"currency",currency:"PLN",maximumFractionDigits:2});};

export function TenderValueSettings({settings,canEdit,busy,onSave}:{settings?:StoredValueThresholds|null;canEdit:boolean;busy:boolean;onSave:(thresholds:ValueThresholds)=>Promise<boolean>}) {
  const thresholds=valueThresholds(settings),[error,setError]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const d=new FormData(event.currentTarget);
    const next=parseValueThresholds({value_low_max_pln:d.get("low"),value_mid_max_pln:d.get("mid")});
    if(!next){setError("Drugi próg musi być wyższy od pierwszego. Wpisz dodatnie kwoty PLN.");return;}
    setError("");await onSave(next);
  }
  return <section className={styles.panel} aria-labelledby="value-thresholds-title">
    <h3 id="value-thresholds-title">Wielkość zamówień na mapie</h3>
    <dl className={valueStyles.legend} aria-label="Aktualna legenda wielkości">
      <div data-tier="small"><dt>$ · mały</dt><dd>do {currency(thresholds.value_low_max_pln)}</dd></div>
      <div data-tier="medium"><dt>$$ · średni</dt><dd>powyżej {currency(thresholds.value_low_max_pln)} do {currency(thresholds.value_mid_max_pln)}</dd></div>
      <div data-tier="large"><dt>$$$ · duży</dt><dd>powyżej {currency(thresholds.value_mid_max_pln)}</dd></div>
    </dl>
    <p className={styles.muted}>Symbole oznaczają skalę zamówienia w PLN, nie dolary. Progi dotyczą udokumentowanej kwoty tak, jak ją podano. Pokazujemy netto lub brutto; nie przeliczamy VAT bez danych. Brak wartości lub dowodu oznacza „nieznana”.</p>
    {canEdit&&<form key={`${thresholds.value_low_max_pln}:${thresholds.value_mid_max_pln}`} className={styles.stack} onSubmit={submit}>
      <div className={styles.facts}>
        <label className={styles.field}>Górny próg małych ($), PLN<input type="number" name="low" min="0.01" max={VALUE_MAX_PLN} step="0.01" required defaultValue={thresholds.value_low_max_pln}/></label>
        <label className={styles.field}>Górny próg średnich ($$), PLN<input type="number" name="mid" min="0.01" max={VALUE_MAX_PLN} step="0.01" required defaultValue={thresholds.value_mid_max_pln}/></label>
      </div>
      {error&&<p role="alert">{error}</p>}
      <button className={styles.primary} disabled={busy}>Zapisz progi wielkości</button>
    </form>}
  </section>;
}

export function TenderValueEditor({tender,settings,canEdit,busy,onSave}:{tender:TenderValue&{id?:string;offer_deadline?:string|null};settings?:StoredValueThresholds|null;canEdit:boolean;busy:boolean;onSave:(value:ValueInput|null)=>Promise<boolean>}) {
  const clearDraft=useContext(DraftFormContext);
  const tier=classifyTenderValue(tender,settings),[error,setError]=useState(""),[kind,setKind]=useState(tender.value_kind??"official_estimate"),[clearConfirm,setClearConfirm]=useState(false);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),30_000);return()=>window.clearInterval(timer);},[]);
  const budgetAvailable=!!tender.offer_deadline&&Date.parse(tender.offer_deadline)<=now;
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=event.currentTarget,d=new FormData(form),basis=kind==="buyer_budget"?"gross":d.get("basis");
    const next=parseTenderValue({amount_pln:d.get("amount"),basis,kind,source_url:d.get("source"),evidence:d.get("evidence"),confirmed:d.get("confirmed")==="on"});
    if(!next){setError("Wpisz dodatnią kwotę PLN, źródło HTTPS, opis dowodu i potwierdź dane.");return;}
    if(kind==="buyer_budget"&&!budgetAvailable){setError("Budżet można zapisać dopiero po terminie składania ofert.");return;}
    setError("");if(await onSave(next))clearDraft(form);
  }
  return <section className={styles.panel}>
    <h3>Wartość zamówienia</h3>
    {tier?<><p><strong>{tier} · {currency(tender.value_pln)} {valueBasisLabel(tender.value_basis)}</strong> · {VALUE_KIND_LABELS[tender.value_kind!]}</p>
      <p className={styles.muted}><a href={tender.value_source_url!} target="_blank" rel="noreferrer">Źródło wartości ↗</a> · {tender.value_evidence}</p></>:<p className={styles.muted}>Wartość nieznana. Nie przypisujemy wielkości na podstawie wadium, kodu CPV, cen ofert ani naszego kosztorysu.</p>}
    {canEdit&&<details><summary>{tier?"Zmień lub usuń potwierdzoną wartość":"Dodaj potwierdzoną wartość"}</summary>
      <form data-tender-draft="true" inert={busy} className={styles.stack} onSubmit={submit}>
        <label className={styles.field}>Podstawa danych<select name="kind" value={kind} onChange={event=>setKind(event.target.value as typeof kind)}>
          {Object.entries(VALUE_KIND_LABELS).map(([id,label])=><option key={id} value={id} disabled={id==="buyer_budget"&&!budgetAvailable}>{label}{id==="buyer_budget"&&!budgetAvailable?" (dopiero po terminie ofert)":""}</option>)}
        </select></label>
        <div className={styles.facts}>
          <label className={styles.field}>Kwota całego postępowania (PLN)<input type="number" name="amount" step="0.01" min="0.01" max={VALUE_MAX_PLN} required defaultValue={tender.value_pln??""}/></label>
          <label className={styles.field}>Podstawa kwoty<select name="basis" key={kind} defaultValue={kind==="buyer_budget"?"gross":tender.value_basis??""} disabled={kind==="buyer_budget"} required><option value="" disabled>Wybierz zgodnie z dokumentem</option><option value="net">Netto (bez VAT)</option><option value="gross">Brutto (z VAT)</option></select></label>
        </div>
        <label className={styles.field}>Link HTTPS do dokumentu źródłowego<input name="source" type="url" maxLength={2048} required defaultValue={tender.value_source_url??""}/></label>
        <label className={styles.field}>Gdzie w dokumencie widnieje kwota? (np. strona, punkt, fragment)<textarea name="evidence" maxLength={1000} required defaultValue={tender.value_evidence??""}/></label>
        <label><input name="confirmed" type="checkbox" required/> Potwierdzam, że źródło określa tę kwotę, walutę PLN, podstawę netto/brutto i zakres całego postępowania.</label>
        {error&&<p role="alert">{error}</p>}
        <button className={styles.primary} disabled={busy}>Zapisz wartość bez zmiany etapu</button>
      </form>
      {tier&&<div className={styles.stack}>{clearConfirm?<><p role="status">Usunięcie spowoduje, że mapa pokaże wartość nieznaną. Historia źródła zostanie zachowana.</p><div className={styles.actions}><button type="button" className={styles.button} disabled={busy} onClick={async()=>{if(await onSave(null))setClearConfirm(false);}}>Potwierdź usunięcie</button><button type="button" className={styles.button} onClick={()=>setClearConfirm(false)}>Anuluj</button></div></>:<button type="button" className={styles.button} disabled={busy} onClick={()=>setClearConfirm(true)}>Ustaw wartość jako nieznaną</button>}</div>}
    </details>}
  </section>;
}
