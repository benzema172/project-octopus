"use client";
import {useState} from "react";
import {ALTERNATIVE_COSTS,ALTERNATIVE_LIMIT,alternativeBasis,blankAlternative,compareAlternatives,type AltBasis,type AltDoc,type AltOption,type AltDraft} from "@/lib/tenders/technical-alternatives";
import type {EstimateInput} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
type Props={input:EstimateInput;documentKey:string|null;revision:number;pending:number;current:boolean;documents:readonly AltDoc[];now:number;onRow?:(id:string)=>void;onDocument?:(id:string)=>void};
const money=(n:number)=>new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"}).format(n/100);
const num=(n:number)=>n.toLocaleString("pl-PL",{maximumFractionDigits:3});
const width={width:"100%",maxWidth:"100%",minWidth:0,boxSizing:"border-box" as const};
function OptionEditor({o,index,basis,onChange,onDocument}:{o:AltOption;index:number;basis:AltBasis;onChange:(o:AltOption)=>void;onDocument?:Props["onDocument"]}){
 const [query,setQuery]=useState(""),[page,setPage]=useState(0);
 const update=(patch:Partial<AltOption>)=>onChange({...o,...patch,costReviewed:false});
 const tech=(patch:Partial<AltOption>)=>update({...patch,approval:"concept",sourceId:"",approvalNote:"",sourceLocation:""});
 const found=basis.sources.filter(p=>(p.title+" "+p.quote).toLocaleLowerCase("pl-PL").includes(query.toLocaleLowerCase("pl-PL")));
 const source=basis.sources.find(p=>p.key===o.sourceId);
 const selectedMissing=source&&!found.slice(page*20,(page+1)*20).some(p=>p.key===o.sourceId);
 const field=(title:string,value:string,set:(v:string)=>void,max=500,area=false)=><label className={base.field}>{title}{area?<textarea style={width} maxLength={max} value={value} onChange={e=>set(e.target.value)}/>:<input style={width} maxLength={max} value={value} onChange={e=>set(e.target.value)}/>}</label>;
 return <fieldset className={s.alternativeOption}><legend>Technologia {index===0?"A":"B"}</legend>
 {field("Nazwa technologii",o.name,v=>tech({name:v}),100)}{field("Parametry i zgodność z wymaganiami",o.parameters,v=>tech({parameters:v}),1200,true)}{field("Ograniczenia, ryzyka, próby i uzgodnienia",o.risks,v=>tech({risks:v}),1200,true)}
 <div className={s.alternativeEvidence}><label className={base.field}>Dopuszczenie<select style={width} value={o.approval} onChange={e=>update({approval:e.target.value==="reviewed"?"reviewed":"concept",sourceId:"",approvalNote:"",sourceLocation:""})}><option value="concept">Koncepcja do uzgodnienia</option><option value="reviewed">Ręcznie zweryfikowane dopuszczenie</option></select></label>
 {o.approval==="reviewed"&&<>
 <p className={base.muted}>Wyłącznie aktualny fragment projektu, SWZ, STWiOR lub wyjaśnień. Samo podobieństwo nie dowodzi dopuszczenia. Zweryfikuj pełny dokument, warunki i zmiany.</p>
 {field("Szukaj w dostępnych fragmentach",query,v=>{setQuery(v);setPage(0);},200)}
 <label className={base.field}>Dokładny fragment<select style={width} value={o.sourceId} onChange={e=>update({sourceId:e.target.value,approvalNote:"",sourceLocation:""})}><option value="">Wybierz cytat</option>{selectedMissing&&<option value={source.key}>{source.title.slice(0,70)} · wybrany cytat</option>}{found.slice(page*20,(page+1)*20).map(p=><option key={p.key} value={p.key}>{p.title.slice(0,60)} · {p.pageLabel?"str. "+p.pageLabel:"fragment "+p.offset} · {p.quote.slice(0,90)}</option>)}</select></label>
 {found.length>20&&<div className={base.actions}><button type="button" className={base.button} disabled={!page} onClick={()=>setPage(page-1)}>← Cytaty</button><small>{page+1}/{Math.ceil(found.length/20)}</small><button type="button" className={base.button} disabled={(page+1)*20>=found.length} onClick={()=>setPage(page+1)}>Cytaty →</button></div>}
 {source&&<article className={base.listItem}><strong>{source.title} · wersja {source.version} · {source.pageLabel?"str. "+source.pageLabel:"offset "+source.offset}</strong><blockquote>{source.quote}</blockquote>{onDocument&&<button type="button" className={base.button} onClick={()=>{if(window.confirm("Przejście do dokumentacji zamknie lokalny scenariusz bez zapisu. Kontynuować?"))onDocument(source.documentId);}}>Przejdź do dokumentu źródłowego</button>}</article>}
 {source&&!source.pageLabel&&field("Punkt / strona zweryfikowana w oryginale",o.sourceLocation,v=>update({sourceLocation:v}),200)}
 {field("Dlaczego ten fragment dopuszcza dokładnie tę technologię i zakres?",o.approvalNote,v=>update({approvalNote:v}),500,true)}
 </>}
 </div>
 <h4>Wydajność i własna robocizna · 30 zł/r-g</h4>
 <div className={s.grid}>{([["Własne r-g łącznie","hours"],["Czas realizacji (dni)","days"],["Liczba osób własnej ekipy","crew"]] as const).map(([label,key])=><label key={key} className={base.field}>{label}<input style={width} inputMode="decimal" value={o[key]} onChange={e=>update({[key]:e.target.value})}/></label>)}</div>
 {field("Źródło wydajności i czasu; przy zerowych r-g wyjaśnij usługę zewnętrzną",o.laborBasis,v=>update({laborBasis:v}),500,true)}
 <h4>Koszty bezpośrednie netto całego wybranego obmiaru</h4>
 <p className={base.muted}>Nie są to stawki jednostkowe. Wpisz pełne koszty, nie dodawaj ponownie paliwa, operatora, dostawy ani załadunku zawartych już w innej kategorii. Brak danych zostaw pusty, a uzasadnione zero wpisz jako 0.</p>
 {ALTERNATIVE_COSTS.map(([key,label])=><div className={s.alternativeCost} key={key}><label className={base.field}>{label} [zł]<input style={width} inputMode="decimal" value={o.costs[key].amount} onChange={e=>update({costs:{...o.costs,[key]:{...o.costs[key],amount:e.target.value}}})}/></label><label className={base.field}>Podstawa kwoty / zera (ilość × stawka, źródło, co obejmuje)<textarea style={width} maxLength={500} value={o.costs[key].basis} onChange={e=>update({costs:{...o.costs,[key]:{...o.costs[key],basis:e.target.value}}})}/></label></div>)}
 <label className={s.confirmCosts}><input type="checkbox" checked={o.costReviewed} onChange={e=>onChange({...o,costReviewed:e.target.checked})}/> Potwierdzam koszt całego wybranego zakresu, brak podwójnego liczenia i wyjaśnienie zer oraz własnych r-g. Wszystkie wymagane prace i koszty towarzyszące są ujęte.</label>
 </fieldset>;
}
function Composer({basis,now,onRow,onDocument}:{basis:AltBasis;now:number;onRow?:Props["onRow"];onDocument?:Props["onDocument"]}){
 const [draft,setDraft]=useState<AltDraft>(()=>({rowIds:[],scope:"",scopeReviewed:false,options:[blankAlternative(),blankAlternative()]}));
 const [query,setQuery]=useState(""),[page,setPage]=useState(0),[choice,setChoice]=useState(""),[preview,setPreview]=useState(false),[confirmed,setConfirmed]=useState(false);
 const changed=(patch:Partial<AltDraft>)=>{setDraft(d=>({...d,...patch}));setPreview(false);setConfirmed(false);};
 const scopeChange=(patch:Partial<AltDraft>)=>changed({...patch,scopeReviewed:false,options:draft.options.map(o=>({...o,costReviewed:false,approval:"concept",sourceId:"",approvalNote:"",sourceLocation:""})) as AltDraft["options"]});
 const available=basis.rows.filter(r=>!draft.rowIds.includes(r.id)&&(r.label+" "+r.reference).toLocaleLowerCase("pl-PL").includes(query.toLocaleLowerCase("pl-PL")));
 const result=compareAlternatives(draft,basis);
 const download=()=>{if(!result.ok||!preview||!confirmed)return;const data={schema:1,kind:"technical-alternatives-local",preparedAt:new Date(now).toISOString(),result,limitation:"Lokalne porównanie szacunkowe wyłącznie tego zakresu. Kwoty w groszach netto. Dopuszczenie to ręczna ocena, nie decyzja projektanta. Brak zmiany kosztorysu i wysyłki."};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="TenderLoop-technologie-v"+basis.revision+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <div className={base.stack} style={{minWidth:0,overflowWrap:"anywhere"}}><p className={base.notice}>Porównanie pomocnicze jednego zakresu z zapisanej rewizji FULL {basis.revision}. Nie jest czwartym kosztorysem, zmianą projektu ani akceptacją rozwiązania przez zamawiającego.</p>
 <p className={base.muted}>{basis.rows.length} jednoznacznych pozycji · {basis.excluded} wyłączonych · {basis.sources.length} fragmentów aktualnych dokumentów. {basis.sourcePartial?"Dostęp do wyciągów jest częściowy; brak cytatu nie oznacza zakazu ani dopuszczenia. ":""}{basis.reviewIssues.length?"FULL zawiera inne uwagi — wynik dotyczy tylko wybranego zakresu.":""}</p>
 <h4>1. Wspólny zakres</h4>
 {draft.rowIds.map((id,i)=>{const r=basis.rows.find(x=>x.id===id);if(!r)return null;return <article className={base.listItem} key={id}><strong>{i===0?"Obmiar główny: ":"Zakres towarzyszący: "}{r.label}</strong><p>{num(r.quantity)} {r.unit} · {money(r.savedCents)} zapisane netto</p><small>{r.reference} · {r.documentRevision}</small><div className={base.actions}>{onRow&&<button type="button" className={base.button} onClick={()=>onRow(id)}>Przejdź do pozycji</button>}<button type="button" className={base.button} onClick={()=>scopeChange({rowIds:draft.rowIds.filter(x=>x!==id)})}>Usuń z porównania</button></div></article>})}
 <label className={base.field}>Szukaj pozycji FULL<input style={width} value={query} onChange={e=>{setQuery(e.target.value);setChoice("");setPage(0);}}/></label>
 <label className={base.field}>Dodaj pozycję<select style={width} value={choice} onChange={e=>setChoice(e.target.value)}><option value="">Wybierz zapisany obmiar</option>{available.slice(page*40,(page+1)*40).map(r=><option key={r.id} value={r.id}>{r.label.slice(0,110)} · {num(r.quantity)} {r.unit}</option>)}</select></label>
 {available.length>40&&<div className={base.actions}><button type="button" className={base.button} disabled={!page} onClick={()=>{setPage(page-1);setChoice("");}}>← Pozycje</button><span>{page+1}/{Math.ceil(available.length/40)}</span><button type="button" className={base.button} disabled={(page+1)*40>=available.length} onClick={()=>{setPage(page+1);setChoice("");}}>Pozycje →</button></div>}
 <button type="button" className={base.button} disabled={!choice||draft.rowIds.length>=ALTERNATIVE_LIMIT||!available.some(r=>r.id===choice)} onClick={()=>{scopeChange({rowIds:[...draft.rowIds,choice]});setChoice("");setPage(0);}}>Dodaj do wspólnego zakresu ({draft.rowIds.length}/{ALTERNATIVE_LIMIT})</button>
 <label className={base.field}>Granice i wymagane parametry wspólnego zakresu<textarea style={width} maxLength={1200} value={draft.scope} onChange={e=>scopeChange({scope:e.target.value})}/></label>
 <label className={s.confirmCosts}><input type="checkbox" checked={draft.scopeReviewed} onChange={e=>changed({scopeReviewed:e.target.checked})}/> Obie technologie obejmują identyczny zakres, ilości, jednostki i wymagania jakościowe/techniczne, a wybrane pozycje nie dublują prac. Pierwsza pozycja jest podstawą wydajności.</label>
 {draft.scopeReviewed&&draft.rowIds.length>0&&<><h4>2. Porównaj technologie</h4><div className={s.alternativeColumns}>{draft.options.map((o,i)=><OptionEditor key={i} index={i} o={o} basis={basis} onDocument={onDocument} onChange={next=>changed({options:i===0?[next,draft.options[1]]:[draft.options[0],next]})}/>)}</div>
 {!result.ok?<p role="status" className={base.notice}>{result.error}</p>:<><button type="button" className={base.primary} onClick={()=>{setPreview(!preview);setConfirmed(false);}}>{preview?"Ukryj wynik":"Pokaż porównanie technologii"}</button>{preview&&<>
 <h4>3. Wynik dla wybranych pozycji</h4><div className={s.costTile}><small>Zapisany FULL · tylko wybrany zakres, stawka {num(result.savedLaborRate)} zł/r-g</small><strong>{money(result.savedCents)}</strong>{result.savedLaborRate!==30&&<small>Historyczna stawka różni się od 30 zł/r-g. To tylko informacja o zapisanej podstawie, nie przeliczona alternatywa.</small>}</div>
 <div className={s.alternativeColumns}>{result.results.map((r,i)=><article className={s.costTile} data-alternative={r.approval} key={i}><strong>{i===0?"A":"B"} · {r.name}</strong><small>{r.approval==="reviewed"?"Dopuszczenie potwierdzone ręczną oceną cytatu":"Koncepcja do uzgodnienia"}</small><strong>{money(r.total)}</strong><small>{num(r.days)} dni · {num(r.hours)} r-g własnych · {r.crew} osób · {num(r.productivity)} {result.primary.unit}/dzień (obmiar główny)</small><small>Robocizna: {money(r.laborCents)}</small>{r.parts.map(p=><small key={p.kind}>{ALTERNATIVE_COSTS.find(([k])=>k===p.kind)?.[1]}: {money(p.amountCents)}</small>)}{r.evidence&&<small>{r.evidence.title}, wersja {r.evidence.version}, {r.evidence.location}</small>}</article>)}</div>
 {result.approved?<div className={s.costTile}><small>Różnica B − A dla tego samego zakresu</small><strong>{money(result.deltaCents!)} · {num(result.daysDelta!)} dni</strong><small>Szacunek, nie automatyczny wybór technologii. Sprawdź raz jeszcze dokumentację i ryzyka.</small></div>:<p className={base.notice}>Co najmniej jedna technologia jest koncepcją. Kwoty są szacunkami wariantów do uzgodnienia; nie pokazujemy różnicy jako porównania dopuszczonych rozwiązań.</p>}
 <label className={s.confirmCosts}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam przegląd wyniku i jego ograniczeń.</label><button type="button" className={base.button} disabled={!confirmed} onClick={download}>Pobierz lokalne porównanie JSON</button>
 </>}</>}
 </>}
 </div>;
}
export default function TenderTechnicalAlternatives(props:Props){
 const [open,setOpen]=useState(false);
 const basis=open?alternativeBasis(props.input,props.documentKey,props.revision,props.pending,props.current,props.documents):null;
 return <section className={base.panel} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}} aria-label="Alternatywne rozwiązania techniczne"><h3>Alternatywne rozwiązania techniczne</h3><button type="button" className={base.button} aria-expanded={open} onClick={()=>{if(open&&basis?.ok&&!window.confirm("Zamknięcie usuwa lokalny niezapisany scenariusz. Kontynuować?"))return;setOpen(!open);}}>{open?"Zamknij porównanie":"Otwórz porównanie technologii"}</button>{open&&(basis?.ok?<Composer key={basis.revision+":"+basis.documentKey} basis={basis} now={props.now} onRow={props.onRow} onDocument={props.onDocument}/>:<p className={base.notice}>{basis?.error}</p>)}</section>;
}
