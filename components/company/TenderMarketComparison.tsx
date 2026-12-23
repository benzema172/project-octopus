"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { compareMarketPrice, makeHypotheticalPrice, marketCostTarget, marketOpeningStats, type HypotheticalPrice, type MarketOpening, type MarketAward } from "@/lib/tenders/market-comparison";
import styles from "./TenderLoop.module.css";

type Saved<T>={id:string;created_at:string;detail:T};
type Records={benchmark:Saved<HypotheticalPrice>|null;opening:Saved<MarketOpening>|null;award:Saved<MarketAward>|null};
type Props={workspaceId:string;tenderId:string;revision:number;canFreeze:boolean;canWrite:boolean;busy:boolean;mutate:(action:string,payload:Record<string,unknown>,message?:string)=>Promise<boolean>};
const currency=(n:number|null|undefined)=>typeof n==="number"?n.toLocaleString("pl-PL",{style:"currency",currency:"PLN"}):"Nieznana";
const delta=(n:number|null|undefined)=>typeof n==="number"?(n>0?"+":"")+currency(n):"—";
const date=(v:string)=>new Date(v).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"});
const warsawFormat=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Warsaw",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function observedDate(value:string){
  const nominal=Date.parse(value+":00Z");
  if(!Number.isFinite(nominal))return null;
  const valid=[1,2].map(hour=>new Date(nominal-hour*3600000)).filter(instant=>warsawFormat.format(instant).replace(" ","T")===value);
  return valid.length===1?valid[0].toISOString():null;
}
function sourceLink(value:string){try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password?<a href={u.href} target="_blank" rel="noreferrer">Dokument źródłowy</a>:null;}catch{return null;}}
const val=(d:FormData,key:string)=>String(d.get(key)??"").trim();
const amount=(d:FormData,key:string)=>val(d,key)===""?null:Number(val(d,key));
export default function TenderMarketComparison({workspaceId,tenderId,revision,canFreeze,canWrite,busy,mutate}:Props){
  const [records,setRecords]=useState<Records|null>(null),[error,setError]=useState("");
  const [offers,setOffers]=useState([{id:1,bidder:"",gross:""}]);
  const [cancelled,setCancelled]=useState(false);
  const [targetProfit,setTargetProfit]=useState(10);
  const query=useCallback(async(signal?:AbortSignal):Promise<Records>=>{
    const response=await fetch(`/api/company/tenders?${new URLSearchParams({workspaceId,tenderId,format:"market-comparison"})}`,{cache:"no-store",signal});
    if(!response.ok)throw new Error("Nie udało się odczytać porównania cen.");
    return await response.json() as Records;
  },[workspaceId,tenderId]);
  const load=useCallback(async()=>{
    try{setRecords(await query());setError("");}catch{setError("Nie udało się odczytać porównania cen.");}
  },[query]);
  useEffect(()=>{
    const controller=new AbortController();
    query(controller.signal).then(data=>{if(!controller.signal.aborted){setRecords(data);setError("");}})
      .catch(()=>{if(!controller.signal.aborted)setError("Nie udało się odczytać porównania cen.");});
    return ()=>controller.abort();
  },[query]);
  const benchmark=records?.benchmark?.detail, opening=records?.opening?.detail, award=records?.award?.detail;
  const comparison=benchmark?compareMarketPrice(benchmark,opening,award):null;
  const stats=opening?marketOpeningStats(opening):null;
  const targets=benchmark&&stats?[["Najniższa oferta",stats.lowest],["Druga oferta",stats.second],["Mediana",stats.median],["Budżet zamawiającego",opening?.budgetGross??null]].flatMap(([label,price])=>{if(typeof price!=="number"||price<=0)return [];const result=marketCostTarget(benchmark,price,targetProfit);return result?[{label:String(label),...result}]:[];}):[];
  async function save(e:FormEvent<HTMLFormElement>,action:string,observation:(d:FormData)=>Record<string,unknown>){
    e.preventDefault();const form=e.currentTarget,d=new FormData(form);
    if(await mutate(action,{tenderId,...observation(d)}))await load();
  }
  return <section className={`${styles.panel} ${styles.stack}`} aria-label="Cena hipotetyczna i wyniki rynku">
    <h3>Symulacja startu w przetargu</h3>
    <p className={styles.muted}>Zapis porównawczy służy wyłącznie do nauki cen rynkowych. Nie składa oferty i nie zmienia statusu postępowania. Porównuj wyłącznie ceny brutto za ten sam zakres lub tę samą część.</p>
    {error&&<p role="alert">{error} <button className={styles.button} onClick={()=>void load()}>Ponów</button></p>}
    {!records&&!error&&<p role="status">Wczytuję porównanie…</p>}
    {benchmark&&<><div className={`${styles.summary} ${styles.marketSummary}`}>
      <div data-market="net"><small>Hipotetyczna cena netto</small><strong>{currency(benchmark.net)}</strong></div><div data-market="gross"><small>Hipotetyczna cena brutto</small><strong>{currency(benchmark.gross)}</strong></div>
      <div data-market="cost"><small>Koszt FULL</small><strong>{currency(benchmark.directCost)}</strong></div><div data-market="rank"><small>Miejsce cenowe (hipotetyczne)</small><strong>{comparison?.hypotheticalRank!=null?`${comparison.hypotheticalRank}${comparison.hypotheticalRankThrough!==comparison.hypotheticalRank?`–${comparison.hypotheticalRankThrough}`:""} / ${comparison.submittedOffersCount!+1}`:"Brak otwarcia"}</strong></div>
    </div><p>{benchmark.source} · zapis {date(records!.benchmark!.created_at)} · narzut {benchmark.overhead}% · zysk od kosztu {benchmark.profit}% · VAT {benchmark.vatRate}%</p><p className={styles.notice}>Cena zamrożona. Kolejne rewizje kosztorysu jej nie zmienią.</p></>}
    {records&&!benchmark&&canFreeze&&revision>0&&<details><summary>Zamroź hipotetyczną cenę wariantu FULL</summary><form className={styles.stack} onSubmit={e=>save(e,"freezeHypotheticalPrice",d=>({benchmark:{revision,overhead:amount(d,"overhead"),profit:amount(d,"profit"),vatRate:amount(d,"vat")}}))}>
      <div className={styles.facts}><label className={styles.field}>Narzut na koszty (%)<input type="number" name="overhead" min="0" max="100" step="0.01" defaultValue="0" required/></label><label className={styles.field}>Zysk od kosztu po narzucie (%)<input type="number" name="profit" min="0" max="100" step="0.01" defaultValue="20" required/></label><label className={styles.field}>Potwierdzony VAT (%)<input type="number" name="vat" min="0" max="100" step="0.01" required/></label></div>
      <p className={styles.muted}>Rewizja {revision}. Zapis jednorazowy przed terminem składania ofert; podaj właściwą stawkę VAT.</p><button className={styles.primary} disabled={busy}>Zapisz cenę hipotetyczną (bez składania)</button></form></details>}
    {opening&&<div className={styles.stack}><h4>Informacja z otwarcia</h4><p>{date(opening.publishedAt)} · {sourceLink(opening.sourceUrl)} · faktyczne oferty: {opening.offers.length}</p><p>Budżet zamawiającego: {currency(opening.budgetGross)}{comparison?.budget&&<> · różnica naszej ceny: {delta(comparison.budget.delta)}</>}</p>
      {opening.offers.length>0&&<ul>{(comparison?.offers??opening.offers).map((offer,i)=><li className={styles.marketOffer} key={i}><strong>{offer.bidder}</strong>: {currency(offer.gross)}{"delta" in offer&&<> · różnica naszej ceny: {delta(offer.delta as number)}</>}</li>)}</ul>}
      {comparison?.lowest&&<p className={styles.notice}>Różnica wobec najniższej: {delta(comparison.lowest.delta)} ({comparison.lowest.deltaPercent?.toLocaleString("pl-PL")}%). To porównanie wyłącznie cen, nie punktacja ani przewidywany zwycięzca.</p>}
    </div>}
    {stats&&<div className={styles.stack} aria-label="Statystyka otwarcia ofert"><h4>Rozkład cen ofertowych</h4><div className={`${styles.summary} ${styles.marketSummary}`}><div><small>Najniższa</small><strong>{currency(stats.lowest)}</strong></div><div><small>Mediana</small><strong>{currency(stats.median)}</strong></div><div><small>Najwyższa</small><strong>{currency(stats.highest)}</strong></div><div><small>Powyżej budżetu</small><strong>{stats.aboveBudget===null?"Brak budżetu":`${stats.aboveBudget} / ${stats.count}`}</strong></div></div></div>}
    {benchmark&&stats&&<details className={styles.marketOptimization} open><summary>Analiza obniżenia ceny po otwarciu</summary><div className={styles.stack}><p className={styles.muted}>Symulacja na zamrożonym koszcie FULL, z zachowaniem narzutu i VAT. Nie zmienia historycznego kosztorysu ani nie wycenia faktycznych oszczędności.</p><div className={styles.marketScenarioGrid}>{[0,5,10,15,20].map(profit=>{const quote=makeHypotheticalPrice({...benchmark,profit});return <div key={profit}><small>Zysk {profit}% od kosztu po narzucie</small><strong>{currency(quote?.gross)}</strong></div>;})}</div><label className={styles.field}>Docelowy zysk od kosztu po narzucie (%)<input type="range" min="0" max="30" step="1" value={targetProfit} onChange={e=>setTargetProfit(Number(e.target.value))}/><output>{targetProfit}%</output></label><div className={styles.marketTargetGrid}>{targets.map(t=><article key={t.label} data-saving={t.requiredSaving>0}><h5>{t.label}</h5><p>Cel brutto: <strong>{currency(t.targetGross)}</strong></p><p>Maks. koszt FULL netto: <strong>{currency(t.maximumDirectCost)}</strong></p>{t.requiredSaving>0?<p>Potrzebna redukcja: <strong>{currency(t.requiredSaving)} ({t.requiredSavingPercent.toLocaleString("pl-PL")}%)</strong></p>:<p>Zapas kosztowy: <strong>{currency(t.headroom)}</strong></p>}</article>)}</div><p className={styles.notice}>Próg matematyczny, nie zalecenie do złożenia oferty. Zweryfikuj ilości, dostawców, wydajność, sprzęt, ryzyka, koszty finansowania i gwarancję. Nie pomijaj robót.</p></div></details>}
    {award&&<div className={styles.stack}><h4>Rozstrzygnięcie</h4><p>{date(award.publishedAt)} · {sourceLink(award.sourceUrl)}</p>{award.outcome==="cancelled"?<p>Unieważniono: {award.note}</p>:<p><strong>{award.bidder}</strong>: {currency(award.gross)}{comparison?.award&&<> · różnica naszej ceny: {delta(comparison.award.delta)}</>}</p>}</div>}
    {records&&canWrite&&<><details><summary>Dodaj informację z otwarcia</summary><form className={styles.stack} onSubmit={e=>save(e,"logMarketOpening",d=>({observation:{sourceUrl:val(d,"source"),publishedAt:observedDate(val(d,"published")),budgetGross:amount(d,"budget"),offers:offers.filter(o=>o.bidder.trim()||o.gross.trim()).map(o=>({bidder:o.bidder,gross:o.gross.trim()?Number(o.gross):null}))}}))}>
      <label className={styles.field}>Link HTTPS do opublikowanej informacji<input name="source" type="url" required/></label><label className={styles.field}>Data i godzina publikacji (czas polski)<input type="datetime-local" name="published" required/></label><label className={styles.field}>Budżet brutto (PLN, opcjonalnie)<input name="budget" type="number" min="0" step="0.01"/></label>
      {offers.map(o=><div className={styles.facts} key={o.id}><label className={styles.field}>Wykonawca<input value={o.bidder} onChange={e=>setOffers(previous=>previous.map(x=>x.id===o.id?{...x,bidder:e.target.value}:x))}/></label><label className={styles.field}>Cena brutto<input value={o.gross} type="number" min="0.01" step="0.01" onChange={e=>setOffers(previous=>previous.map(x=>x.id===o.id?{...x,gross:e.target.value}:x))}/></label><button type="button" className={styles.button} onClick={()=>setOffers(previous=>previous.filter(x=>x.id!==o.id))}>Usuń wiersz</button></div>)}
      <div className={styles.actions}><button type="button" className={styles.button} disabled={offers.length>=100} onClick={()=>setOffers(previous=>[...previous,{id:Math.max(0,...previous.map(x=>x.id))+1,bidder:"",gross:""}])}>Dodaj ofertę</button><button className={styles.primary} disabled={busy}>Zapisz obserwację z otwarcia</button></div></form></details>
      <details><summary>Dodaj rozstrzygnięcie</summary><form className={styles.stack} onSubmit={e=>save(e,"logMarketAward",d=>({observation:{sourceUrl:val(d,"source"),publishedAt:observedDate(val(d,"published")),outcome:cancelled?"cancelled":"selected",bidder:val(d,"bidder"),gross:amount(d,"gross"),note:val(d,"note")}}))}>
      <label className={styles.field}>Link HTTPS do wyniku<input name="source" type="url" required/></label><label className={styles.field}>Data publikacji (czas polski)<input type="datetime-local" name="published" required/></label><label className={styles.field}>Wynik<select value={cancelled?"cancelled":"selected"} onChange={e=>setCancelled(e.target.value==="cancelled")}><option value="selected">Wybrano wykonawcę</option><option value="cancelled">Unieważniono</option></select></label>
      {!cancelled&&<><label className={styles.field}>Zwycięzca<input name="bidder" required/></label><label className={styles.field}>Cena brutto<input name="gross" type="number" min="0.01" step="0.01" required/></label></>}<label className={styles.field}>{cancelled?"Uzasadnienie":"Uwagi (opcjonalnie)"}<textarea name="note" required={cancelled} maxLength={3000}/></label><button className={styles.primary} disabled={busy}>Zapisz rozstrzygnięcie</button></form></details></>}
  </section>;
}
