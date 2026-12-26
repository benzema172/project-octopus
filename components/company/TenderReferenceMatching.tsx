"use client";
import {useEffect,useState} from "react";
import styles from "./TenderLoop.module.css";
import {parseCompanyEvidenceState,type CompanyEvidenceState} from "@/lib/tenders/company-evidence";
import {readQualificationMatrix} from "@/lib/tenders/qualification-matrix";
import {parseReferenceCriterion,referenceCandidates,referenceSelection,type ReferenceCriterion,type ReferenceCandidate} from "@/lib/tenders/reference-matching";
import {localWarsawDate} from "@/lib/tenders/subcontractor-comparison";
type Props={workspaceId:string;checklist:unknown;documentKey:string;pending:number};
type Filter={count:string;phrases:string;from:string;to:string;basis:ReferenceCriterion["basis"];minimum:string};
const initial:Filter={count:"1",phrases:"",from:"",to:"",basis:"gross",minimum:""};
const cLabels={candidate:"Kandydat do weryfikacji",review:"Dane nieustalone / sprawdź",outside:"Poza zadanym filtrem"};
const checkLabels={match:"Zgodne z filtrem",review:"Sprawdź zakres",outside:"Poza okresem",unknown:"Nieustalone",below:"Poniżej progu",not_required:"Nie wymagano",current:"Aktualny wg zapisu",expired:"Wygasły"};
const format=(v:number|null|undefined)=>v==null?"Nieustalone":v.toLocaleString("pl-PL",{style:"currency",currency:"PLN"});
function Result({row,selected,disabled,onToggle}:{row:ReferenceCandidate;selected:boolean;disabled:boolean;onToggle:()=>void}){
 const r=row.record,w=r.referenceWork;
 return <article className={styles.documentSemanticCitation} style={{minWidth:0,overflowWrap:"anywhere"}}>
 <div><strong>{r.title}</strong><span>{cLabels[row.status]}</span></div>
 <p>{r.issuer} · {r.reference}</p><small>Umowa / zadanie: {w?.workIdentifier??"nieustalone"} · zakończenie: {w?.completedOn??"nieustalone"} · wystawiono: {r.issuedOn??"nieustalone"}</small>
 <p>Zakres: {r.scope}</p><p>Wartość netto: {format(r.valueNet)} · brutto: {format(w?.valueGross)}</p><p>Zakres udokumentowanej wartości: {w?.valuedScope??"nieustalony"}</p>
 <dl className={styles.facts}><div><dt>Rodzaj i zakres</dt><dd>{checkLabels[row.checks.scope]}</dd></div><div><dt>Data wykonania</dt><dd>{checkLabels[row.checks.completion]}</dd></div><div><dt>Wartość</dt><dd>{checkLabels[row.checks.value]}</dd></div><div><dt>Zakres wartości</dt><dd>{checkLabels[row.checks.valuedScope]}</dd></div><div><dt>Dowód firmy</dt><dd>{checkLabels[row.checks.evidence]}</dd></div></dl>
 <small>Odwołanie do oryginału: {r.source}</small>
 {row.duplicate&&<p className={styles.notice}>Kilka dokumentów z tym samym identyfikatorem zadania. Nie licz ich jako kilku umów.</p>}
 {row.status==="candidate"&&<label className={styles.field}><span><input type="checkbox" checked={selected} disabled={disabled} onChange={onToggle}/> Sprawdziłem źródło, rzeczywisty zakres, wartość, zakończenie i odrębność tej umowy. Wskaż do ręcznej listy.</span></label>}
 </article>;
}
function Panel({workspaceId,checklist,documentKey,pending}:Props){
 const matrix=readQualificationMatrix(checklist),row=matrix.rows.references;
 const [data,setData]=useState<CompanyEvidenceState|null>(null),[error,setError]=useState(""),[reload,setReload]=useState(0),[filter,setFilter]=useState<Filter>(initial),[attested,setAttested]=useState(false),[applied,setApplied]=useState<ReferenceCriterion|null>(null),[selected,setSelected]=useState<string[]>([]),[copied,setCopied]=useState(false);
 const allowed=!!row.requirement&&!!row.source&&!documentKey.startsWith("unknown:");
 const today=localWarsawDate();
 useEffect(()=>{if(!allowed)return;const ctrl=new AbortController();fetch("/api/company/tenders/company-evidence?workspaceId="+encodeURIComponent(workspaceId),{signal:ctrl.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error??"Brak dostępu do biblioteki.");const state=parseCompanyEvidenceState(b.state);if(!state)throw Error("Nieprawidłowa odpowiedź biblioteki.");if(!ctrl.signal.aborted){setData(state);setError("");}}).catch(e=>{if(!ctrl.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Błąd odczytu.");}});return()=>ctrl.abort();},[allowed,workspaceId,reload]);
 function invalidate(){setAttested(false);setApplied(null);setSelected([]);setCopied(false);}
 function change<K extends keyof Filter>(key:K,value:Filter[K]){setFilter(f=>({...f,[key]:value}));invalidate();}
 const criterion=parseReferenceCriterion({count:Number(filter.count),phrases:filter.phrases.split("\n").map(x=>x.trim()).filter(Boolean),from:filter.from,to:filter.to,basis:filter.basis,minimum:filter.basis==="none"?null:filter.minimum.trim()?Number(filter.minimum):null});
 const results=data&&applied?referenceCandidates(data,applied,today):[];
 const checked=applied?referenceSelection(results,selected,applied.count):null;
 const chosen=results.filter(x=>selected.includes(x.record.id));
 function toggle(r:ReferenceCandidate){setCopied(false);setSelected(prev=>prev.includes(r.record.id)?prev.filter(id=>id!==r.record.id):[...prev.filter(id=>!results.some(x=>x.record.id===id&&x.workKey===r.workKey)),r.record.id]);}
 const copyText=applied&&data&&checked?.valid&&chosen.length?["Lista kandydatów do ręcznej weryfikacji (nie potwierdzenie spełniania SWZ)",row.requirement,"Źródło: "+row.source,"Rewizja biblioteki: "+data.revision,"Data porównania: "+today,...chosen.map(r=>[r.record.title,r.record.issuer,r.record.reference,r.record.referenceWork?.workIdentifier,r.record.referenceWork?.completedOn,applied.basis==="none"?"wartość niewymagana":(applied.basis==="gross"?"brutto ":"netto ")+format(applied.basis==="gross"?r.record.referenceWork?.valueGross:r.record.valueNet),r.record.source].join(" · "))].join("\n"):null;
 return <div className={styles.stack} style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}>
 <p className={styles.notice}>Tylko administratorzy Przetargów. Porównanie wskazuje kandydatów z biblioteki dowodów, a nie potwierdza spełnienia warunku SWZ. Nie sumuje wartości kilku umów, nie przelicza netto na brutto, nie uznaje daty wystawienia za zakończenie robót.</p>
 {!allowed?<p>Najpierw zapisz w macierzy kwalifikacji dokładny aktualny warunek referencji i źródło. Nieustalony zestaw dokumentów uniemożliwia porównanie.</p>:<>
 <div className={styles.listItem}><strong>Warunek zapisany w macierzy</strong><p style={{whiteSpace:"pre-wrap"}}>{row.requirement}</p><small>Źródło: {row.source}</small></div>
 {!!pending&&<p className={styles.notice}>Są oczekujące wyjaśnienia. Przed wskazaniem kandydatów sprawdź, czy wymagania są aktualne.</p>}
 <button type="button" className={styles.button} onClick={()=>{invalidate();setData(null);setError("");setReload(n=>n+1);}}>Odśwież bibliotekę i wyczyść wyniki</button>
 {error&&<p role="alert" className={styles.notice}>{error}</p>}
 {!data&&!error&&<p role="status">Wczytuję bibliotekę…</p>}
 {data&&<><p className={styles.muted}>Biblioteka, rewizja {data.revision} · {data.records.filter(r=>r.type==="reference"&&!r.archived).length} aktywnych dowodów referencyjnych. Jeden warunek na raz. Wprowadź osobno każdy niezależny warunek z SWZ; nie łącz różnych zakresów przez sumowanie.</p>
 <div className={styles.grid}><label className={styles.field}>Liczba odrębnych umów<input type="number" min={1} max={10} value={filter.count} onChange={e=>change("count",e.target.value)}/></label>
 <label className={styles.field}>Podstawa wartości<select value={filter.basis} onChange={e=>change("basis",e.target.value as Filter["basis"])}><option value="gross">Brutto PLN</option><option value="net">Netto PLN</option><option value="none">Warunek nie określa wartości</option></select></label>
 {filter.basis!=="none"&&<label className={styles.field}>Minimalna wartość jednej umowy / wymaganego zakresu (PLN)<input type="number" min=".01" step=".01" value={filter.minimum} onChange={e=>change("minimum",e.target.value)}/></label>}
 <label className={styles.field}>Zakończenie od (włącznie)<input type="date" value={filter.from} onChange={e=>change("from",e.target.value)}/></label>
 <label className={styles.field}>Zakończenie do (włącznie)<input type="date" value={filter.to} onChange={e=>change("to",e.target.value)}/></label></div>
 <label className={styles.field}>Wymagany rodzaj i zakres — od 1 do 5 krótkich fraz, każda w osobnym wierszu<textarea rows={3} maxLength={604} placeholder={"sieć wodociągowa\nroboty ziemne"} value={filter.phrases} onChange={e=>change("phrases",e.target.value)}/></label>
 <p className={styles.muted}>Frazy są porównywane dosłownie, bez uwzględniania odmian i synonimów. Brak zgodności tekstowej to nieustalone, nie automatyczna dyskwalifikacja. Jeśli warunek nie ma ograniczeń okresu, użyj odpowiedniego szerokiego zakresu zgodnie z dokumentacją.</p>
 <label><input type="checkbox" checked={attested} onChange={e=>{setAttested(e.target.checked);setApplied(null);setSelected([]);setCopied(false);}}/> Zweryfikowałem aktualny warunek i źródło, powyższe kryteria opisują pojedynczy warunek bez dopowiadania brakujących danych.</label>
 <button type="button" className={styles.primary} disabled={!criterion||!attested} onClick={()=>{if(criterion){setApplied(criterion);setSelected([]);setCopied(false);}}}>Porównaj referencje</button>
 {applied&&<><strong role="status">{results.filter(r=>r.status==="candidate").length} kandydatów · {results.filter(r=>r.status==="review").length} do wyjaśnienia · {results.filter(r=>r.status==="outside").length} poza filtrem</strong>
 <p className={styles.notice}>Wskazane po ręcznej weryfikacji: {checked?.count??0}/{applied.count} odrębnych identyfikatorów. Nawet przy osiągnięciu tej liczby status kwalifikacji pozostaje nieustalony do osobnej decyzji w macierzy.</p>
 {!results.length&&<p>Brak aktywnych referencji w bibliotece. Nie ustalono spełnienia warunku.</p>}
 {results.map(r=><Result key={r.record.id} row={r} selected={selected.includes(r.record.id)} disabled={!!pending||chosen.some(x=>x.record.id!==r.record.id&&x.workKey===r.workKey)} onToggle={()=>toggle(r)}/>)}
 {!!pending&&<p className={styles.muted}>Wskazywanie i kopiowanie zablokowane do wyjaśnienia zmian.</p>}
 {copyText&&!pending&&<><button type="button" className={styles.button} onClick={()=>{void navigator.clipboard.writeText(copyText).then(()=>setCopied(true)).catch(()=>setCopied(false));}}>Kopiuj ręczną listę dowodów</button>{copied&&<p role="status">Skopiowano listę. Macierz nie została zmieniona.</p>}<details><summary>Podgląd tekstu do ręcznego użycia</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{copyText}</pre></details></>}
 </>}
 </>}
 </>}
 </div>;
}
export default function TenderReferenceMatching(props:Props){
 const [open,setOpen]=useState(false);
 return <section className={styles.panel} aria-label="Dopasowanie referencji do SWZ" style={{minWidth:0,maxWidth:"100%"}}><h3>Dopasowanie referencji do SWZ</h3><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij dopasowanie":"Otwórz dopasowanie referencji"}</button>{open&&<Panel key={props.documentKey+"|"+props.pending+"|"+JSON.stringify(readQualificationMatrix(props.checklist))} {...props}/>}</section>;
}
