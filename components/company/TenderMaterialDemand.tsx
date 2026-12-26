"use client";
import {useMemo,useState} from "react";
import styles from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import {collectMaterialDemand,convertMaterialGroup,consolidateMaterialGroup,materialDemandReport,materialDemandCsv,MATERIAL_UNITS,type MaterialGroup,type MaterialApproval,type MaterialIssue,type MaterialScan} from "@/lib/tenders/material-demand";
import type {EstimateInput} from "@/lib/tenders/estimates";
const selectStyle={width:"100%",maxWidth:"100%",minWidth:0};
const format=(n:number,u:string)=>n.toLocaleString("pl-PL",{maximumSignificantDigits:13})+" "+u;
const display=(n:number|null)=>n===null?"—":n.toLocaleString("pl-PL",{maximumSignificantDigits:13});
const familyNames={mass:"masa",length:"długość",area:"powierzchnia",volume:"objętość",pieces:"sztuki"};
const issues:Record<MaterialIssue["reason"],string>={missing_recipe:"Brak rozpisanej receptury – nie zakładamy ilości z obmiaru pracy",invalid_recipe:"Receptura niezgodna z zapisaną pozycją",duplicate_row:"Zduplikowany identyfikator pozycji",invalid_row:"Nieprawidłowa pozycja lub odwołanie",unsupported_unit:"Nieobsługiwana jednostka – bez wymiany na inną",out_of_range:"Nieprawidłowa ilość lub nieuzgadnialny krok zakupu"};
type Props={input:EstimateInput;documentKey:string|null;current:boolean;now:number;onRow?:(id:string)=>void};
function download(text:string,name:string,type:string){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function GroupReview({group,approval,current,onReview,onRow}:{group:MaterialGroup;approval:MaterialApproval|undefined;current:boolean;onReview:(a:MaterialApproval|null)=>void;onRow?:Props["onRow"]}){
 const options=MATERIAL_UNITS[group.family],defaultUnit=options[0][0];
 const [unit,setUnit]=useState(approval?.unit??defaultUnit);
 const initial=convertMaterialGroup(group,unit)?.commonIncrement??null;
 const [step,setStep]=useState(approval?String(approval.increment):initial===null||group.family==="pieces"&&initial===0?"":String(initial)),[consent,setConsent]=useState(!!approval),[page,setPage]=useState(0);
 const converted=useMemo(()=>convertMaterialGroup(group,unit),[group,unit]);
 const increment=step.trim()!==""?Number(step):NaN;
 const proposed=consent&&converted?consolidateMaterialGroup(group,{unit,increment,confirmed:true}):null;
 const accepted=approval?consolidateMaterialGroup(group,approval):null;
 function invalidate(){setConsent(false);onReview(null);}
 return <article className={styles.listItem} style={{minWidth:0,overflowWrap:"anywhere"}}>
 <h4>{group.name}</h4><small>{group.sources.length} składników · {familyNames[group.family]} · dostawa {group.delivery==="included"?"wchodzi w cenę receptury":"osobno"} · {accepted?"Zatwierdzona grupa":"Kandydat do sprawdzenia"}</small>
 <p className={styles.notice}>Połącz tylko rzeczywiście identyczne parametry (np. DN, PN, rodzaj i gatunek materiału), zakresy bez powtórzeń oraz zgodny sposób dostawy. Samo podobieństwo nazwy nie potwierdza zgodności.</p>
 <label className={styles.field}>Jednostka zestawienia<select style={selectStyle} value={unit} disabled={!current} onChange={e=>{const u=e.target.value,c=convertMaterialGroup(group,u)?.commonIncrement??null;setUnit(u);setStep(c===null||group.family==="pieces"&&c===0?"":String(c));invalidate();}}>{options.map(([u])=><option key={u} value={u}>{u}</option>)}</select></label>
 {converted?<>
 <div className={s.grid}>{([["Ilość netto",converted.net],["Odpad",converted.loss],["Zapotrzebowanie",converted.required],["Zakupy oddzielnie",converted.separatePurchase]] as const).map(([label,n])=><div key={label} className={s.costTile}><small>{label}</small><strong>{format(n,unit)}</strong></div>)}</div>
 <small>Wartości powyżej to matematyczny podgląd grupy kandydatów; przed zatwierdzeniem nie są zestawieniem zakupowym.</small>
 <h4>Źródła i przeliczniki ({converted.sources.length})</h4>
 {converted.sources.slice(page*15,(page+1)*15).map(l=><div key={l.rowId+":"+l.materialIndex} className={styles.listItem}><strong>{l.rowLabel} · składnik {l.materialIndex+1}</strong><p>{l.reference||"Brak odwołania"} · {l.documentRevision||"wersja opisu nieustalona"} · {l.pricingPending?"cena pozycji niepotwierdzona":"receptura zapisana"}</p><small>1 {l.unit} = {format(l.factor,unit)} · netto {display(l.net)}, odpad {display(l.loss)}, potrzebne {display(l.required)}, zakup {display(l.purchased)} {l.unit}; krok {display(l.increment)} {l.unit}</small>
 <p>Po przeliczeniu: {format(l.requiredConverted,unit)} wymagane, {format(l.purchasedConverted,unit)} zakup osobno.</p>
 {onRow&&<button type="button" className={styles.button} onClick={()=>onRow(l.rowId)}>Przejdź do pozycji</button>}</div>)}
 {converted.sources.length>15&&<div className={styles.actions}><button type="button" className={styles.button} disabled={page===0} onClick={()=>setPage(p=>p-1)}>← Źródła</button><small>{page+1}/{Math.ceil(converted.sources.length/15)}</small><button type="button" className={styles.button} disabled={(page+1)*15>=converted.sources.length} onClick={()=>setPage(p=>p+1)}>Źródła →</button></div>}
 <label className={styles.field}>Potwierdzony wspólny krok zakupu ({unit})<input type="number" min={group.family==="pieces"?1:0} step={group.family==="pieces"?1:"any"} value={step} disabled={!current} onChange={e=>{setStep(e.target.value);invalidate();}}/></label>
 <small>{converted.commonIncrement===null?"Różne kroki w recepturach – ustal wspólny krok samodzielnie.":group.family==="pieces"&&converted.commonIncrement===0?"W recepturach brak kroku; dla sztuk podaj całkowity krok co najmniej 1.":"Wspólny krok w recepturach: "+format(converted.commonIncrement,unit)+". Potwierdź lub zmień."} {group.family!=="pieces"?"0 oznacza zakup ilości dokładnej, bez zaokrąglania do opakowania.":""}</small>
 <label><input type="checkbox" checked={consent} disabled={!current} onChange={e=>{setConsent(e.target.checked);if(!e.target.checked)onReview(null);}}/> Potwierdzam identyczny materiał, jednostki, brak powtórzeń, dostawę i realny krok zakupu.</label>
 {proposed&&<div className={styles.listItem}><strong>Zakup łącznie: {format(proposed.purchase,unit)}</strong><p>{proposed.packages===null?"Bez opakowań":proposed.packages+" opakowań / kroków zakupu"} · różnica wobec zakupów oddzielnie: {format(proposed.quantityDifference,unit)}.</p><small>Dodatnia różnica oznacza mniejszą ilość, ujemna większą. Nie jest to oszczędność pieniężna.</small></div>}
 {consent&&!proposed&&<p role="alert">Nieprawidłowy krok lub ilość poza bezpiecznym zakresem. Sprawdź jednostkę i opakowania.</p>}
 <button type="button" className={styles.primary} disabled={!proposed||!current||!!accepted} onClick={()=>onReview({unit,increment,confirmed:true})}>{accepted?"Grupa zatwierdzona":"Zatwierdź grupę"}</button>
 </>:<p role="alert">Nie udało się przeliczyć grupy w tej jednostce. Nie ustalono sumy.</p>}
 </article>;
}
function CoverageList({scan,onRow}:{scan:MaterialScan;onRow?:Props["onRow"]}){
 const [page,setPage]=useState(0),[servicePage,setServicePage]=useState(0);
 return <><details className={styles.listItem}><summary><strong>Wyłączenia z zestawienia ({scan.issues.length})</strong></summary>{!scan.issues.length&&<p>Brak wykrytych wyłączeń w zapisanym zakresie receptur.</p>}{scan.issues.slice(page*20,(page+1)*20).map((l,i)=><div className={styles.listItem} key={l.rowId+":"+l.materialIndex+":"+i}><strong>{l.rowLabel}{l.materialIndex===null?"":" · składnik "+(l.materialIndex+1)}</strong><p>{issues[l.reason]}{l.material?" · "+l.material:""}{l.unit?" ("+l.unit+")":""}</p><small>{l.reference}</small>{onRow&&l.rowId!=="nieustalony"&&<button className={styles.button} type="button" onClick={()=>onRow(l.rowId)}>Przejdź do pozycji</button>}</div>)}
 {scan.issues.length>20&&<div className={styles.actions}><button className={styles.button} type="button" disabled={!page} onClick={()=>setPage(p=>p-1)}>← Wyłączenia</button><small>{page+1}/{Math.ceil(scan.issues.length/20)}</small><button className={styles.button} type="button" disabled={(page+1)*20>=scan.issues.length} onClick={()=>setPage(p=>p+1)}>Wyłączenia →</button></div>}</details>
 <details className={styles.listItem}><summary><strong>Receptury bez materiałów ({scan.laborOnlyRows.length})</strong></summary>{scan.laborOnlyRows.slice(servicePage*20,(servicePage+1)*20).map((r,i)=><div key={r.rowId+":"+i}><p>{r.rowLabel} · {r.reference||"brak odwołania"} · {r.reason}</p></div>)}{scan.laborOnlyRows.length>20&&<div className={styles.actions}><button className={styles.button} type="button" disabled={!servicePage} onClick={()=>setServicePage(p=>p-1)}>←</button><small>{servicePage+1}/{Math.ceil(scan.laborOnlyRows.length/20)}</small><button className={styles.button} type="button" disabled={(servicePage+1)*20>=scan.laborOnlyRows.length} onClick={()=>setServicePage(p=>p+1)}>→</button></div>}</details></>;
}
function MaterialReview({input,documentKey,current,now,onRow}:{input:EstimateInput;documentKey:string|null;current:boolean;now:number;onRow?:Props["onRow"]}){
 const scan=useMemo(()=>collectMaterialDemand(input),[input]),[approvals,setApprovals]=useState<Record<string,MaterialApproval>>({}),[query,setQuery]=useState(""),[page,setPage]=useState(0),[selected,setSelected]=useState<string|null>(null);
 const filtered=scan.groups.filter(g=>g.name.toLocaleLowerCase("pl-PL").includes(query.toLocaleLowerCase("pl-PL")));
 const group=scan.groups.find(g=>g.id===selected),count=Object.keys(approvals).length,report=useMemo(()=>documentKey?materialDemandReport(scan,approvals,documentKey,new Date(now).toISOString()):null,[scan,approvals,documentKey,now]);
 const writable=current&&!scan.rejected&&!!documentKey;
 function change(id:string,review:MaterialApproval|null){setApprovals(previous=>{const next={...previous};if(review)next[id]=review;else delete next[id];return next;});}
 return <div className={styles.stack} style={{minWidth:0,overflowWrap:"anywhere"}}>
 <p className={styles.notice}>Zapisana rewizja FULL {scan.revision}. Sumujemy składniki zapisanych, zgodnych receptur, nie pozycje robót, nie kopie zapytań i nie ceny. Grupy są propozycją według dokładnej nazwy, rodziny jednostki i dostawy. Zatwierdzaj każdą specyfikację i krok osobno. Zestawienie jest lokalne; nie zmienia wyceny.</p>
 {!writable&&<p role="status" className={styles.notice}>Zapis jest nieaktualny, brak pełnego źródła, są zmiany robocze lub oczekujące wyjaśnienia. Eksport i zatwierdzenie zablokowane.</p>}
 {documentKey==="[]"&&<p className={styles.notice}>Brak zapisanych wersji dokumentów: zestawienie nie potwierdza zgodności materiałów z projektem.</p>}
 <div className={s.grid}>{([["Pozycje FULL",scan.fullRows],["Zgodne receptury",scan.recipeRows],["Składniki",scan.components],["Zatwierdzone grupy",count+"/"+scan.groups.length],["Wyłączenia",scan.issues.length]] as const).map(([k,v])=><div className={s.costTile} key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
 <CoverageList scan={scan} onRow={onRow}/>
 <label className={styles.field}>Szukaj grupy materiałowej<input value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setSelected(null);}}/></label>
 <div className={styles.stack}>{filtered.slice(page*20,(page+1)*20).map(g=><button key={g.id} type="button" aria-pressed={selected===g.id} className={selected===g.id?styles.primary:styles.button} style={{...selectStyle,textAlign:"left",whiteSpace:"normal",overflowWrap:"anywhere"}} onClick={()=>setSelected(selected===g.id?null:g.id)}>{g.name} · {familyNames[g.family]} · {g.sources.length} składników · {g.delivery==="included"?"dostawa w cenie":"dostawa osobno"} · {approvals[g.id]?"zatwierdzona":"sprawdź"}</button>)}</div>
 {filtered.length>20&&<div className={styles.actions}><button className={styles.button} type="button" disabled={!page} onClick={()=>{setPage(p=>p-1);setSelected(null);}}>← Grupy</button><small>{page+1}/{Math.ceil(filtered.length/20)}</small><button className={styles.button} type="button" disabled={(page+1)*20>=filtered.length} onClick={()=>{setPage(p=>p+1);setSelected(null);}}>Grupy →</button></div>}
 {group&&<GroupReview key={group.id} group={group} approval={approvals[group.id]} current={writable} onReview={a=>change(group.id,a)} onRow={onRow}/>}
 <p role="status">{!report?"Zestawienie niedostępne.":report.partial?"Zestawienie częściowe – niezweryfikowane grupy lub wyłączenia pozostają osobno.":"Zestawienie zapisanych receptur, nie świadectwo kompletności projektu."}</p>
 <div className={styles.actions}><button type="button" className={styles.button} disabled={!writable||!report?.confirmed.length} onClick={()=>{if(report)download(materialDemandCsv(report),"zapotrzebowanie-materialowe-v"+scan.revision+".csv","text/csv;charset=utf-8");}}>Pobierz CSV do Excela</button><button type="button" className={styles.button} disabled={!writable||!report?.confirmed.length} onClick={()=>{if(report)download(JSON.stringify(report,null,2),"zapotrzebowanie-materialowe-v"+scan.revision+".json","application/json");}}>Pobierz protokół JSON ze źródłami</button></div>
 <small>CSV obejmuje wyłącznie zatwierdzone grupy oraz liczniki braków; JSON zawiera również niezatwierdzone źródła i powody wyłączeń. Dane pozostają w tej przeglądarce do pobrania.</small>
 </div>;
}
export default function TenderMaterialDemand(props:Props){
 const [open,setOpen]=useState(false);
 return <section className={styles.panel} aria-label="Zbiorcze zapotrzebowanie materiałów" style={{minWidth:0,maxWidth:"100%"}}><h3>Zbiorcze zapotrzebowanie materiałów</h3><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij zestawienie":"Otwórz zestawienie materiałów"}</button>{open&&<MaterialReview key={(props.input.revision??0)+":"+(props.documentKey??"unknown")+":"+String(props.current)} {...props}/>}</section>;
}
