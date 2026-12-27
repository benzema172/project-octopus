"use client";
import {useMemo,useState} from "react";
import {estimateBreakdown,costLabels} from "../../lib/tenders/estimate-review";
import {groupedEstimateCosts,TRADE_GROUPS,TRADE_LABELS,SOURCE_GROUPS,SOURCE_LABELS,type GroupTotal} from "../../lib/tenders/estimate-grouping";
import type {EstimateResult,EstimateVariant,EstimateRow} from "../../lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import g from "./TenderEstimateCostStructure.module.css";
const money=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
type Mode="components"|"source"|"trade";
const modes:[Mode,string][]=[["components","Składniki"],["source","Źródła pozycji"],["trade","Branże"]];
function GroupLine({label,total,trade,groupKey}:{label:string;total:GroupTotal;trade:boolean;groupKey:string}){
 const evidence=trade?[total.explicit?"Oznaczenia branży: "+total.explicit:"",total.suggested?"Sugestie: "+total.suggested:"",total.conflict?"Konflikty: "+total.conflict:"",total.unknown?"Do przypisania: "+total.unknown:""].filter(Boolean).join(" · "):"";
 return <li className={g.line} data-group={groupKey}>
  <div><strong>{label}</strong><small>Wycenione: {total.priced} · Bez ceny: {total.pending}</small>{evidence&&<small>{evidence}</small>}</div>
  <b>{total.priced?money.format(total.cents/100):"Brak wycenionych"}</b>
 </li>;
}
export default function TenderEstimateCostStructure({result,variant,laborRate,rows}:{result:EstimateResult;variant:EstimateVariant;laborRate:number;rows:readonly EstimateRow[]}){
 const [mode,setMode]=useState<Mode>("components");
 const breakdown=useMemo(()=>mode==="components"?estimateBreakdown(result,variant,laborRate):null,[mode,result,variant,laborRate]);
 const grouped=useMemo(()=>mode==="components"?null:groupedEstimateCosts(result.variants[variant],rows),[mode,result,variant,rows]);
 return <div className={g.root}>
  <div className={g.switch} role="group" aria-label="Podział kosztów">{modes.map(([key,label])=><button key={key} type="button" className={base.button} aria-pressed={mode===key} onClick={()=>setMode(key)}>{label}</button>)}</div>
  {breakdown&&<><div className={s.grid}>{Object.entries(costLabels).filter(([key])=>key!=="rounding"||breakdown.rounding!==0).map(([key,label])=><div key={key} className={s.costTile} data-cost={key}><small>{label}</small><strong>{money.format(breakdown[key as keyof typeof breakdown])}</strong></div>)}</div><p className={base.muted}>Podział nie obejmuje narzutu ani zysku. Różnice groszowe wynikają z zaokrąglenia każdej pozycji.</p></>}
  {grouped&&(!grouped.reconciled?<p className={base.alert} role="alert">Nie można uzgodnić sum grup z wycenionymi pozycjami. Sprawdź nieprawidłowe lub powtórzone pozycje; nie pokazujemy niespójnych sum.</p>:<>
   <p className={base.muted}>{mode==="trade"?"Branże są propozycją z opisu lub zapisanego oznaczenia, nie potwierdzonym przypisaniem. Koszty wspólne i sprzeczne wskazania pozostają do przypisania.":"Podział według zapisanego źródła każdej pozycji (przedmiar, projekt, uzupełnienie)."} Każda pozycja występuje w jednej grupie. Nie sumuj obu podziałów razem.</p>
   <ul className={g.list} aria-label={mode==="trade"?"Sugerowane branże":"Źródła pozycji"}>{mode==="trade"?TRADE_GROUPS.filter(k=>grouped.byTrade[k].priced>0||grouped.byTrade[k].pending>0).map(k=><GroupLine key={k} groupKey={k} label={TRADE_LABELS[k]} total={grouped.byTrade[k]} trade/>):SOURCE_GROUPS.filter(k=>grouped.bySource[k].priced>0||grouped.bySource[k].pending>0).map(k=><GroupLine key={k} groupKey={k} label={SOURCE_LABELS[k]} total={grouped.bySource[k]} trade={false}/>)}</ul>
   <div className={g.total}><div><strong>{grouped.complete?"Koszt bezpośredni netto":"Tylko wyceniona część netto"}</strong><small>{grouped.priced}/{grouped.scopeCount} pozycji wycenionych · {grouped.pending} bez ceny{grouped.excluded? " · "+grouped.excluded+" poza poprawnym subtotalem":""}</small></div><b>{grouped.priced?money.format(grouped.subtotalCents/100):"Brak wycenionych"}</b></div>
   <p className={base.muted}>Suma grup jest zgodna z wycenionymi pozycjami bez narzutu i zysku. Nie oznacza pełnej ceny, gdy wycena jest niekompletna.</p>
  </>)}
 </div>;
}
