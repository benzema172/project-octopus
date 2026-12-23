"use client";
import React,{useState} from "react";
import {simulateOffer,validOfferRates,type OfferRates} from "../../lib/tenders/offer-simulator";
import type {EstimateVariant,EstimateResult} from "../../lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderOfferSimulator.module.css";

const VARIANTS:[[EstimateVariant,string],[EstimateVariant,string],[EstimateVariant,string]]=[["boq","Przedmiar"],["design","Projekt"],["full","Pełny zakres"]];
const labels:Record<keyof OfferRates,string>={overhead:"Narzut kosztów (%)",profit:"Zysk od kosztu z narzutem (%)",vat:"VAT (%)"};
const currency=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
const pct=new Intl.NumberFormat("pl-PL",{maximumFractionDigits:2});
const fmt=(n:number)=>currency.format(n);
export default function TenderOfferSimulator({result,estimateOverhead,estimateProfit,dirty}:{result:EstimateResult;estimateOverhead:number;estimateProfit:number;dirty:boolean}){
 const initial=()=>({overhead:String(estimateOverhead),profit:String(estimateProfit),vat:"23"});
 const [inputs,setInputs]=useState(initial);
 const rates={overhead:inputs.overhead.trim()===""?NaN:Number(inputs.overhead),profit:inputs.profit.trim()===""?NaN:Number(inputs.profit),vat:inputs.vat.trim()===""?NaN:Number(inputs.vat)};
 const valid=validOfferRates(rates);
 return <section className={s.panel} aria-label="Symulator ceny ofertowej">
   <div className={base.toolbar}><div><h3>Symulator ceny ofertowej</h3><p className={base.muted}>Porównaj trzy warianty bez zmiany obmiarów, stawek, kosztów ani zapisanej oferty. Podstawa: {dirty?"bieżący kosztorys roboczy":"wczytany kosztorys"}.</p></div><button type="button" className={base.button} onClick={()=>setInputs(initial())}>Przywróć narzut i zysk z kosztorysu, VAT 23%</button></div>
   <div className={s.fields}>{(Object.keys(labels) as Array<keyof OfferRates>).map(k=><label key={k} className={base.field}>{labels[k]}<input type="number" step="any" min={0} max={k==="vat"?100:1000} value={inputs[k]} onChange={e=>setInputs({...inputs,[k]:e.target.value})}/></label>)}</div>
   <p className={base.muted}>Zysk 20% oznacza 20% kosztów powiększonych o narzut, nie 20% ceny sprzedaży. Próg rentowności to koszty bezpośrednie i narzut bez zysku; marża = zysk / cena netto. Przyjęto VAT 23% jako ustawienie przykładowe — sprawdź właściwą stawkę. Wynik nie uwzględnia dodatkowych nieujętych kosztów, rabatów ani podatku dochodowego.</p>
   {!valid&&<p role="alert" className={base.alert}>Wpisz wszystkie stawki: narzut i zysk od 0 do 1000%, VAT od 0 do 100%.</p>}
   <div className={s.cards}>{VARIANTS.map(([key,label])=>{
    const v=result.variants[key],scenario=valid?simulateOffer(v.directCost,rates):null;
    return <article className={s.card} data-variant={key} key={key}><h4>{label}</h4>
       {scenario?<>
        {v.status==="review"&&<p className={s.warning}>Wariant wymaga sprawdzenia.</p>}
        <div className={s.primary}><small>Cena brutto (symulacja)</small><strong>{fmt(scenario.gross)}</strong></div>
        <dl><dt>Koszt bezpośredni</dt><dd>{fmt(scenario.direct)}</dd><dt>Narzut</dt><dd>{fmt(scenario.overheadAmount)}</dd><dt>Zysk kwotowo</dt><dd>{fmt(scenario.profitAmount)}</dd><dt>Cena netto</dt><dd>{fmt(scenario.net)}</dd><dt>VAT</dt><dd>{fmt(scenario.vatAmount)}</dd><dt>Marża zysku</dt><dd>{scenario.profitMargin===null?"—":pct.format(scenario.profitMargin)+"%"}</dd><dt>Próg rentowności netto</dt><dd>{fmt(scenario.breakEvenNet)}</dd><dt>Próg rentowności brutto</dt><dd>{fmt(scenario.breakEvenGross)}</dd></dl>
        {scenario.net>0&&<div className={s.bar} role="img" aria-label="Udziały kosztu bezpośredniego, narzutu i zysku w cenie netto"><span style={{flexGrow:scenario.direct/scenario.net*100,background:"#3482c4"}}/><span style={{flexGrow:scenario.overheadAmount/scenario.net*100,background:"#d88a21"}}/><span style={{flexGrow:scenario.profitAmount/scenario.net*100,background:"#2a9460"}}/></div>}
        <small className={s.legend}>● Koszt <span>● Narzut</span> <b>● Zysk</b></small>
       </>:<p className={base.muted}>{v.directCost===null?"Niepełny wariant — brak wiarygodnej podstawy." : !valid?"Uzupełnij stawki.":"Kwota przekracza zakres bezpiecznej kalkulacji."}</p>}
    </article>;
   })}</div>
 </section>;
}
