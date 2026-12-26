"use client";
import {useMemo,useState} from "react";
import {cashCents,cashCostBasis,cashDue,solveCashFlow,CASH_LIMIT,type CashEvent,type CashDraft,type CashExpense} from "@/lib/tenders/cash-flow";
import {readWorkBook,workPlanCurrent,type WorkPlan} from "@/lib/tenders/work-schedule";
import type {EstimateInput} from "@/lib/tenders/estimates";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";

type Props={input:EstimateInput;checklist:unknown;documentKey:string|null;revision:number;pending:number;current:boolean;now:number;onRow?:(id:string)=>void};
type Basis=Extract<ReturnType<typeof cashCostBasis>,{ok:true}>;
const fmt=new Intl.NumberFormat("pl-PL",{style:"currency",currency:"PLN"});
const money=(n:number)=>fmt.format(n/100);
const width={width:"100%",maxWidth:"100%",minWidth:0};
const categories={supplier:"Dostawca / materiał",labor:"Robocizna",equipment:"Sprzęt",transport:"Transport / wywóz",other:"Inne"};
const kinds={expense:"Wydatek",advance:"Zaliczka od zamawiającego",invoice:"Faktura dla zamawiającego"};
const kindName={...kinds,release:"Zwrot retencji"};
type EditorState={id:string;kind:CashEvent["kind"];label:string;basis:string;day:string;bucket:string;category:CashExpense["category"];net:string;cash:string;days:string;gross:string;deduction:string;retention:string;release:string};
const fresh=(id:string):EditorState=>({id,kind:"expense",label:"",basis:"",day:"",bucket:"",category:"supplier",net:"",cash:"",days:"",gross:"",deduction:"0",retention:"0",release:""});
function fromEvent(e:CashEvent):EditorState{
 const f={...fresh(e.id),kind:e.kind,label:e.label,basis:e.basis};
 if(e.kind==="expense")return {...f,day:e.day,bucket:e.bucket,category:e.category,net:String(e.net/100),cash:String(e.cash/100)};
 if(e.kind==="advance")return {...f,day:e.day,cash:String(e.cash/100)};
 return {...f,day:e.issue,days:String(e.days),gross:String(e.gross/100),deduction:String(e.deduction/100),retention:String(e.retention/100),release:e.release??""};
}
function editorEvent(d:EditorState):CashEvent|null{
 if(!d.label.trim()||!d.basis.trim()||!d.day)return null;
 const common={id:d.id,label:d.label,basis:d.basis};
 if(d.kind==="expense"){
  const net=cashCents(d.net),cash=cashCents(d.cash);return net!==null&&cash!==null&&cash>0&&d.bucket?{...common,kind:d.kind,day:d.day,bucket:d.bucket,category:d.category,net,cash}:null;
 }
 if(d.kind==="advance"){const cash=cashCents(d.cash);return cash!==null&&cash>0?{...common,kind:d.kind,day:d.day,cash}:null;}
 const gross=cashCents(d.gross),deduction=cashCents(d.deduction),retention=cashCents(d.retention),days=d.days.trim()?Number(d.days):NaN,due=cashDue(d.day,days);
 return gross!==null&&gross>0&&deduction!==null&&retention!==null&&deduction+retention<=gross&&due&&(!d.release||retention>0&&d.release>due)?{...common,kind:d.kind,issue:d.day,days,gross,deduction,retention,release:d.release||null}:null;
}
function EventEditor({initial,basis,onSave,onCancel}:{initial:EditorState;basis:Basis;onSave:(e:CashEvent)=>void;onCancel:()=>void}){
 const [d,setD]=useState(initial),patch=(v:Partial<EditorState>)=>setD(p=>({...p,...v}));
 const event=editorEvent(d),bucket=basis.buckets.find(b=>b.id===d.bucket);
 const numberField=(label:string,key:"net"|"cash"|"days"|"gross"|"deduction"|"retention")=><label className={base.field}>{label}<input style={width} inputMode={key==="days"?"numeric":"decimal"} value={d[key]} onChange={e=>patch({[key]:e.target.value})}/></label>;
 return <div className={base.listItem} style={{minWidth:0,overflowWrap:"anywhere"}}><h4>Zdarzenie pieniężne</h4>
 <label className={base.field}>Rodzaj zdarzenia<select style={width} value={d.kind} onChange={e=>patch({kind:e.target.value as EditorState["kind"]})}>{Object.entries(kinds).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <label className={base.field}>Opis zdarzenia<input maxLength={180} value={d.label} onChange={e=>patch({label:e.target.value})}/></label>
 <label className={base.field}>Podstawa terminu i kwoty<input maxLength={300} value={d.basis} onChange={e=>patch({basis:e.target.value})}/></label>
 <label className={base.field}>{d.kind==="invoice"?"Data wystawienia faktury":"Data przepływu gotówki"}<input type="date" style={width} value={d.day} onChange={e=>patch({day:e.target.value})}/></label>
 {d.kind==="expense"&&<><label className={base.field}>Przypisanie kosztu netto<select style={width} value={d.bucket} onChange={e=>patch({bucket:e.target.value})}><option value="">Wybierz aktywność lub dodatkowy wydatek</option>{basis.buckets.map(b=><option key={b.id} value={b.id}>{b.label.slice(0,100)} · {money(b.knownNet)}</option>)}</select></label>
 {bucket&&<p>{bucket.start&&bucket.finish?bucket.start+" → "+bucket.finish+" · ":""}Koszt bezpośredni rozpoznany: {money(bucket.knownNet)}. {bucket.pendingRows?bucket.pendingRows+" pozycji bez ceny.":""}</p>}
 <label className={base.field}>Rodzaj wydatku<select style={width} value={d.category} onChange={e=>patch({category:e.target.value as CashExpense["category"]})}>{Object.entries(categories).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <div className={s.grid}>{numberField("Przypisany koszt netto (PLN)","net")}{numberField("Kwota planowanej płatności (PLN)","cash")}</div><small>Wpisz przypadającą na tę płatność część kosztu netto oraz niezależną kwotę gotówki, np. brutto faktury. Nie wpisuj drugi raz tej samej części kosztu.</small></>}
 {d.kind==="advance"&&numberField("Kwota zaliczki do otrzymania (PLN)","cash")}
 {d.kind==="invoice"&&<><div className={s.grid}>{numberField("Termin płatności (dni kalendarzowe od wystawienia)","days")}{numberField("Faktura brutto przed potrąceniami (PLN)","gross")}{numberField("Rozliczenie otrzymanej zaliczki (PLN)","deduction")}{numberField("Potrącona retencja (PLN)","retention")}</div>
 <label className={base.field}>Data zwrotu retencji (opcjonalna)<input type="date" style={width} value={d.release} onChange={e=>patch({release:e.target.value})}/></label>
 {event?.kind==="invoice"&&<p>Symulowany wpływ {cashDue(event.issue,event.days)}: {money(event.gross-event.deduction-event.retention)}. Bez daty zwrotu retencja pozostaje nieotrzymana.</p>}
 <small>Termin wynika z wpisanych dni, bez automatycznych przesunięć świąt i bez oceny prawnej. Odliczenie wymaga otrzymanej wcześniej zaliczki.</small></>}
 <div className={base.actions}><button type="button" className={base.primary} disabled={!event} onClick={()=>event&&onSave(event)}>Zapisz zdarzenie</button><button type="button" className={base.button} onClick={onCancel}>Anuluj</button></div>
 </div>;
}
function Composer({plan,basis,now,onRow}:{plan:WorkPlan;basis:Basis;now:number;onRow?:Props["onRow"]}){
 const [name,setName]=useState(""),[openingDay,setOpeningDay]=useState(""),[opening,setOpening]=useState(""),[events,setEvents]=useState<CashEvent[]>([]),[editing,setEditing]=useState<EditorState|null>(null),[confirmed,setConfirmed]=useState(false),[preview,setPreview]=useState(false),[page,setPage]=useState(0);
 const draft:CashDraft={name,openingDay,opening:cashCents(opening)??NaN,events};
 const result=solveCashFlow(draft,basis);
 const invalidate=()=>{setConfirmed(false);setPage(0);};
 const download=()=>{if(!result.ok||!confirmed||!preview||editing)return;const data={schema:1,kind:"realization-cash-flow-forecast",savedPlanId:plan.id,revision:plan.revision,documentKey:plan.documentKey,preparedAt:new Date(now).toISOString(),plan,basis,draft,result,limitation:"Symulacja lokalna, ręczne założenia; nie jest ofertą, wyceną bankową ani potwierdzonymi płatnościami. Kwoty w groszach."};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="TenderLoop-cash-flow-v"+plan.revision+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <div className={base.stack} style={{minWidth:0,overflowWrap:"anywhere"}}><p>Harmonogram {plan.name} · rewizja {plan.revision} · {basis.startsOn} → {basis.finishesOn}. Kwoty netto kosztorysu służą wyłącznie kontroli pokrycia. Gotówkę i terminy wpisujesz niezależnie; netto kosztorysu nie jest przepływem bankowym. Rozliczenia podatkowe, koszty pośrednie i inne wydatki poza FULL dodaj osobno według własnych założeń.</p>
 <div className={s.grid}>{[["Rozpoznany koszt netto",money(basis.knownNet)],["FULL netto",basis.fullNet===null?"Niepełny":money(basis.fullNet)],["Bez przypisania",String(basis.unassignedRows)],["Bez potwierdzonej ceny",String(basis.pendingRows)]].map(([l,v])=><div className={s.costTile} key={l}><small>{l}</small><strong>{v}</strong></div>)}</div>
 {basis.fullNet===null||basis.pendingRows>0||basis.unassignedRows>0||basis.reviewIssues>0?<p className={base.notice}>Zakres częściowy lub wymagający sprawdzenia. Plan gotówki nie potwierdza pełnego finansowania wszystkich robót.</p>:null}
 <label className={base.field}>Nazwa scenariusza<input maxLength={150} value={name} onChange={e=>{setName(e.target.value);invalidate();}}/></label>
 <div className={s.grid}><label className={base.field}>Data salda początkowego<input type="date" style={width} value={openingDay} onChange={e=>{setOpeningDay(e.target.value);invalidate();}}/></label><label className={base.field}>Gotówka początkowa (PLN)<input inputMode="decimal" value={opening} onChange={e=>{setOpening(e.target.value);invalidate();}}/></label></div>
 <h4>Przewidywane przepływy ({events.length}/{CASH_LIMIT})</h4>
 {events.map(e=><article key={e.id} className={base.listItem}><strong>{kinds[e.kind]} · {e.label}</strong><p>{e.kind==="invoice"?e.issue+" → "+cashDue(e.issue,e.days)+" · faktura "+money(e.gross)+" · potrącenia "+money(e.deduction+e.retention):e.day+" · "+money(e.cash)}{e.kind==="expense"?" · netto "+money(e.net)+" · "+(basis.buckets.find(b=>b.id===e.bucket)?.label??""):null}</p><small>{e.basis}</small><div className={base.actions}><button type="button" className={base.button} disabled={!!editing} onClick={()=>{setEditing(fromEvent(e));invalidate();}}>Edytuj zdarzenie</button><button type="button" className={base.button} disabled={!!editing} onClick={()=>{setEvents(events.filter(x=>x.id!==e.id));invalidate();}}>Usuń zdarzenie</button></div></article>)}
 {!editing&&<button type="button" className={base.button} disabled={events.length>=CASH_LIMIT} onClick={()=>{setEditing(fresh(crypto.randomUUID()));invalidate();}}>Dodaj przepływ</button>}
 {editing&&<EventEditor key={editing.id} initial={editing} basis={basis} onSave={e=>{setEvents(old=>old.some(x=>x.id===e.id)?old.map(x=>x.id===e.id?e:x):[...old,e]);setEditing(null);invalidate();}} onCancel={()=>setEditing(null)}/>}
 {!editing&&events.length>0&&(!result.ok?<p role="alert">{result.error}</p>:<>
 <button type="button" className={base.button} onClick={()=>{setPreview(!preview);invalidate();}}>{preview?"Zamknij podgląd gotówki":"Pokaż przepływy i finansowanie"}</button>
 {preview&&<>
 <div className={s.grid}>{[["Wpływy",money(result.totalIn)],["Wydatki",money(result.totalOut)],["Saldo końcowe",money(result.closing)],["Szczyt niedoboru gotówki",money(result.peakDeficit)],["Retencja bez terminu zwrotu",money(result.unreleased)],["Zaliczka nierozliczona",money(result.unallocatedAdvance)],["Koszt netto bez przypisanej płatności",money(result.uncoveredNet)]].map(([l,v])=><div className={s.costTile} key={l}><small>{l}</small><strong>{v}</strong></div>)}</div>
 <p className={base.notice}>{result.peakDay?"Największy niedobór: "+result.peakDay+". ":"Brak niedoboru w wpisanym scenariuszu. "}Tego samego dnia przyjęto wydatki przed wpływami. Nie jest to prognoza płynności całej firmy ani gwarancja finansowania.</p>
 {result.unreleased>0&&<p>Retencja pozostaje poza wpływami do czasu podania rzeczywistego terminu zwrotu.</p>}
 {result.unallocatedAdvance>0&&<p>Zaliczka pozostaje częściowo nierozliczona w wpisanych fakturach.</p>}
 <h4>Kontrola kosztu netto według aktywności</h4>
 {result.coverage.map(b=><details key={b.id} className={base.listItem}><summary><strong>{b.label}</strong> · rozpoznany {money(b.knownNet)} / zaplanowany {money(b.plannedNet)} · {b.delta===0?"zgodny z rozpoznanym kosztem":b.delta<0?"brak pokrycia "+money(-b.delta):"nadwyżka "+money(b.delta)}</summary>{b.pendingRows>0&&<p>{b.pendingRows} pozycji bez potwierdzonego kosztu.</p>}{b.rowIds.map(id=><p key={id}>{id} {onRow&&<button type="button" className={base.button} onClick={()=>onRow(id)}>Przejdź do pozycji</button>}</p>)}</details>)}
 {result.outsideSchedule.length>0&&<p className={base.notice}>{result.outsideSchedule.length} płatności przed/po terminie aktywności; sprawdź zaliczki i kredyt kupiecki.</p>}
 <h4>Przepływy miesięczne</h4>
 <div className={s.wrap} role="region" tabIndex={0} aria-label="Przepływy miesięczne"><table className={s.table}><thead><tr>{["Miesiąc","Wpływy","Wydatki","Min. saldo","Saldo końca"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{result.monthly.map(m=><tr key={m.month}><th scope="row">{m.month}</th><td>{money(m.in)}</td><td>{money(m.out)}</td><td>{money(m.minimum)}</td><td>{money(m.balance)}</td></tr>)}</tbody></table></div>
 <h4>Dni z przepływami</h4>
 <div className={s.wrap} role="region" tabIndex={0} aria-label="Przepływy dzienne"><table className={s.table}><thead><tr>{["Data","Przepływy","Wpływy","Wydatki","Min. saldo","Saldo końca"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{result.daily.slice(page*20,(page+1)*20).map(d=><tr key={d.day}><th scope="row">{d.day}</th><td>{result.moves.filter(m=>m.day===d.day).map(m=><div key={m.id}>{kindName[m.kind]}: {m.label}</div>)}</td><td>{money(d.in)}</td><td>{money(d.out)}</td><td>{money(d.minimum)}</td><td>{money(d.balance)}</td></tr>)}</tbody></table></div>
 {result.daily.length>20&&<div className={base.actions}><button className={base.button} type="button" disabled={!page} onClick={()=>setPage(page-1)}>← Dni</button><span>{page+1}/{Math.ceil(result.daily.length/20)}</span><button className={base.button} type="button" disabled={(page+1)*20>=result.daily.length} onClick={()=>setPage(page+1)}>Dni →</button></div>}
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam założenia, pokrycie kosztów, odliczenia zaliczek, retencje i brakujące przepływy. To lokalna symulacja, nie zapis płatności.</label>
 <button type="button" className={base.primary} disabled={!confirmed} onClick={download}>Pobierz scenariusz JSON</button>
 </>}
 </>)}
 </div>;
}

export default function TenderCashFlow({input,checklist,documentKey,revision,pending,current,now,onRow}:Props){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState(""),book=useMemo(()=>readWorkBook(checklist),[checklist]);
 const valid=!!documentKey&&input.revision===revision&&revision>0&&!pending&&current;
 const plans=valid?book?.plans.filter(p=>workPlanCurrent(p,revision,documentKey,pending))??[]:[];
 const plan=plans.find(p=>p.id===selected);
 const basis=open&&plan&&documentKey?cashCostBasis(input,plan,documentKey,revision,pending):null;
 return <section className={base.panel} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}} aria-label="Przepływy pieniężne realizacji"><h3>Przepływy pieniężne realizacji</h3><button type="button" className={base.button} onClick={()=>{if(open&&plan&&!window.confirm("Zamknięcie usuwa lokalny scenariusz. Kontynuować?"))return;setSelected("");setOpen(!open);}}>{open?"Zamknij cash flow":"Otwórz cash flow"}</button>
 {open&&<><p className={base.muted}>Symulacja lokalna, niezależna od narzutu i zysku ofertowego. Nic nie jest przesyłane ani zapisywane w płatnościach. Przed zamknięciem pobierz przejrzany scenariusz.</p>
 {!book?<p role="alert">Nieprawidłowa historia harmonogramów.</p>:!valid||!plans.length?<p className={base.notice}>Potrzebujesz aktualnego zapisanego harmonogramu FULL, bez niezapisanych zmian i nierozpatrzonych wyjaśnień.</p>:<><label className={base.field}>Zapisany harmonogram<select style={width} value={selected} onChange={e=>{if(plan&&!window.confirm("Zmiana planu usuwa lokalny niezapisany scenariusz. Kontynuować?"))return;setSelected(e.target.value);}}><option value="">Wybierz plan</option>{plans.map(p=><option key={p.id} value={p.id}>{p.name} · rew. {p.revision}</option>)}</select></label>{plan&&basis&&(basis.ok?<Composer key={plan.id+":"+revision+":"+documentKey} plan={plan} basis={basis} now={now} onRow={onRow}/>:<p role="alert">{basis.error}</p>)}</>}
 </>}</section>;
}
