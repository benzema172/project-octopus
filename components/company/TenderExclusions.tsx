"use client";
import {useEffect,useState} from "react";
import {addExclusionHistory,emptyExclusions,normalizeExclusionPhrase,parseExclusionState,type ExclusionState,type ExclusionQuery} from "@/lib/tenders/exclusions";
import styles from "./TenderLoop.module.css";

const empty=emptyExclusions();
export function useTenderExclusions(workspaceId:string,userId:string){
 const key="tender-exclusions:v1:"+workspaceId+":"+userId;
 const [stored,setStored]=useState<{key:string;state:ExclusionState}|null>(null);
 const [problem,setProblem]=useState("");
 useEffect(()=>{
  const read=()=>{try{const raw=localStorage.getItem(key);const state=raw===null?emptyExclusions():parseExclusionState(JSON.parse(raw));if(!state)throw Error();setStored({key,state});setProblem("");}catch{setStored({key,state:emptyExclusions()});setProblem("Nie można odczytać lokalnych wykluczeń. Widok bez ukrywania.");}};
  read();const sync=(e:StorageEvent)=>{if(e.key===key||e.key===null)read();};window.addEventListener("storage",sync);return()=>window.removeEventListener("storage",sync);
 },[key]);
 const state=stored?.key===key?stored.state:empty;
 const save=(value:ExclusionState,action:string)=>{
  const updated=parseExclusionState(addExclusionHistory(value,action));
  if(!updated){setProblem("Sprawdź dane i limit (6 reguł, 12 ręcznych ukryć, 12 wyjątków).");return false;}
  try{localStorage.setItem(key,JSON.stringify(updated));setStored({key,state:updated});setProblem("");return true;}
  catch{setProblem("Nie udało się zapisać ustawień w tej przeglądarce. Nie zmieniono widoku.");return false;}
 };
 return {state,save,problem,ready:stored?.key===key};
}
export type ExclusionView=ExclusionQuery["mode"]|"all";
type Props={state:ExclusionState;save:(value:ExclusionState,action:string)=>boolean;problem:string;mode:ExclusionView;onMode:(mode:ExclusionView)=>void;count?:number};
export function TenderExclusions({state,save,problem,mode,onMode,count}:Props){
 const [phrase,setPhrase]=useState(""),[reason,setReason]=useState("");
 const normalized=normalizeExclusionPhrase(phrase);
 const active=state.rules.length+state.hidden.length>0;
 return <details className={styles.panel}><summary>Moje wykluczenia {active?mode==="all"?" (wstrzymane)":count!==undefined?" ("+count+" ukrytych)":" (aktywne)":""}</summary>
 <div className={styles.stack}>
 <p className={styles.muted}>Osobiste reguły widoku listy i mapy, zapisane tylko w tej przeglądarce. Ukrywają wyłącznie nowe postępowania, nigdy obserwowane, analizowane lub ofertowane. Nie odrzucają sprawy i nie zmieniają skanera ani terminarza. Dopasowanie to dokładna fraza w tytule, nie ocena pełnego zakresu.</p>
 {problem&&<p role="alert" className={styles.alert}>{problem}</p>}
 <div className={styles.actions}><button type="button" className={styles.button} aria-pressed={mode==="visible"} onClick={()=>onMode("visible")}>Widoczne</button><button type="button" className={styles.button} disabled={!active} aria-pressed={mode==="hidden"&&active} onClick={()=>onMode("hidden")}>Ukryte {count!==undefined?"("+count+")":""}</button><button type="button" className={styles.button} aria-pressed={mode==="all"} onClick={()=>onMode("all")}>Wszystkie (bez reguł)</button></div>
 <form className={styles.stack} onSubmit={e=>{e.preventDefault();if(save({...state,rules:[...state.rules,{phrase:normalized,reason:reason.trim()}]},"Dodano regułę: "+normalized+" — "+reason.trim())){setPhrase("");setReason("");}}}>
 <label className={styles.field}>Fraza z tytułu<input value={phrase} onChange={e=>setPhrase(e.target.value)} maxLength={50} placeholder="np. bez montażu" required/></label>
 <label className={styles.field}>Uzasadnienie<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={120} placeholder="np. interesują nas roboty, nie same dostawy" required/></label>
 <button type="submit" className={styles.primary} disabled={state.rules.length>=6||normalized.length<3||!reason.trim()||state.rules.some(r=>r.phrase===normalized)}>Dodaj regułę ({state.rules.length}/6)</button>
 </form>
 {state.rules.map(r=><div key={r.phrase} className={styles.toolbar}><span><b>„{r.phrase}”</b> · {r.reason}</span><button type="button" className={styles.button} onClick={()=>save({...state,rules:state.rules.filter(x=>x.phrase!==r.phrase)},"Usunięto regułę: "+r.phrase)}>Usuń</button></div>)}
 {!!state.hidden.length&&<p>Ręcznie ukryte: {state.hidden.length}/12. Przywracaj z listy ukrytych.</p>}
 {!!state.exceptions.length&&<div><p>Wyjątki: {state.exceptions.length}/12. Przywrócone sprawy są odporne na wszystkie reguły.</p><button type="button" className={styles.button} onClick={()=>{if(window.confirm("Usunąć wszystkie wyjątki? Reguły znów będą obowiązywać dla tych nowych pozycji."))save({...state,exceptions:[]},"Wyczyszczono wyjątki");}}>Usuń wszystkie wyjątki</button></div>}
 <details><summary>Historia zmian osobistych ({state.history.length}/40)</summary><ol>{state.history.map((h,i)=><li key={h.at+":"+i}><time dateTime={h.at}>{new Date(h.at).toLocaleString("pl-PL")}</time> · {h.action}</li>)}</ol><small>Nie jest to oficjalny rejestr odrzuconych ofert. Historia tego urządzenia obejmuje ostatnich 40 zmian.</small></details>
 </div></details>;
}
export function TenderExclusionAction({id,title,hidden,reason,state,save}:{id:string;title:string;hidden:boolean;reason:string|null;state:ExclusionState;save:Props["save"]}){
 const [why,setWhy]=useState("");
 const exception=state.exceptions.includes(id);
 if(hidden)return <div className={styles.stack}><small>Ukryte według Twoich reguł: {reason??"reguła lokalna"}</small><button type="button" className={styles.button} disabled={!exception&&state.exceptions.length>=12} onClick={()=>save({...state,hidden:state.hidden.filter(x=>x.id!==id),exceptions:exception?state.exceptions:[...state.exceptions,id]},"Przywrócono jako wyjątek: "+title)}>Przywróć jako wyjątek</button></div>;
 if(exception)return <button type="button" className={styles.button} onClick={()=>save({...state,exceptions:state.exceptions.filter(x=>x!==id)},"Usunięto wyjątek: "+title)}>Usuń wyjątek</button>;
 return <details><summary>Ukryj u mnie</summary><form className={styles.stack} onSubmit={e=>{e.preventDefault();save({...state,hidden:[...state.hidden,{id,reason:why.trim()}]},"Ukryto u mnie: "+title.slice(0,100)+" — "+why.trim());}}><label className={styles.field}>Powód<input maxLength={120} value={why} onChange={e=>setWhy(e.target.value)} required/></label><button type="submit" className={styles.button} disabled={state.hidden.length>=12||!why.trim()}>Ukryj (bez odrzucania)</button></form></details>;
}
