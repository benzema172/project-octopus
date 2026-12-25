"use client";
import {useEffect,useState} from "react";
import {parseFavoriteState,parseFavoriteFilters,parseFavoriteCriteria,MAX_FAVORITE_FILTERS,WADIUM_FILTERS,type FavoriteCriteria,type FavoriteFilter} from "@/lib/tenders/saved-filters";
import styles from "./TenderLoop.module.css";
import s from "./TenderRotationSettings.module.css";
type State=NonNullable<ReturnType<typeof parseFavoriteState>>;
export default function TenderFavoriteFilters({workspaceId,current,onApply}:{workspaceId:string;current:FavoriteCriteria;onApply:(v:FavoriteCriteria)=>void}){
 const [open,setOpen]=useState(false),[state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[name,setName]=useState(""),[generation,setGeneration]=useState(0);
 const url="/api/company/tenders/favorite-filters?workspaceId="+encodeURIComponent(workspaceId);
 useEffect(()=>{if(!open)return;const controller=new AbortController();fetch(url,{cache:"no-store",signal:controller.signal}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error??"Błąd odczytu.");const parsed=parseFavoriteState(b.state);if(!parsed)throw Error("Nieprawidłowa odpowiedź.");if(!controller.signal.aborted){setState(parsed);setError("");}}).catch(e=>{if(!controller.signal.aborted)setError(e.message??"Błąd odczytu.");});return()=>controller.abort();},[open,url,generation]);
 async function save(next:FavoriteFilter[]){if(!state||busy)return;const filters=parseFavoriteFilters(next);if(!filters){setError("Sprawdź nazwę i zestaw filtrów; nazwy muszą być unikalne.");return;}setBusy(true);setError("");
  try{const r=await fetch("/api/company/tenders/favorite-filters",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,revision:state.revision,filters})});const b=await r.json();if(!r.ok)throw Error(b.error??"Błąd zapisu.");const parsed=parseFavoriteState(b.state);if(!parsed)throw Error("Nieprawidłowa odpowiedź.");setState(parsed);setName("");}catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");}finally{setBusy(false);}
 }
 return <details className={s.panel} onToggle={e=>setOpen(e.currentTarget.open)}><summary className={s.summary}><span><b>Ulubione zestawy filtrów</b><small>Prywatne, niezależne od profilu skanera</small></span><strong>{state?state.filters.length+" / "+MAX_FAVORITE_FILTERS:"Moje"}</strong></summary>
 <p className={s.muted}>Zapisuje etap, termin, miejsce, tekst, podgląd promienia, CPV i filtr wadium (dowód BZP albo zapisana kwota). Stosuje zestaw do całej listy i mapy, nie zmienia skanera.</p>
 {error&&<p role="alert" className={s.error}>{error}<button type="button" className={s.button} disabled={busy} onClick={()=>setGeneration(n=>n+1)}>Odśwież</button></p>}
 {open&&!state&&!error&&<small>Wczytuję…</small>}
 {state&&<>
 <form className={styles.stack} onSubmit={e=>{e.preventDefault();const criteria=parseFavoriteCriteria(current);if(criteria)void save([...state.filters,{id:crypto.randomUUID(),name,criteria}]);}}>
 <label className={styles.field}>Nazwa bieżącego zestawu<input maxLength={60} required value={name} onChange={e=>setName(e.target.value)}/></label>
 <button className={s.primary} disabled={busy||state.filters.length>=MAX_FAVORITE_FILTERS||!name.trim()}>Zapisz bieżące filtry</button>
 </form>
 {state.filters.map(row=><article className={styles.listItem} key={row.id}><b style={{overflowWrap:"anywhere"}}>{row.name}</b><small>CPV: {row.criteria.cpv||"Dowolne"} · Wadium: {WADIUM_FILTERS[row.criteria.wadium]} · {row.criteria.radius===null?"Promień skanera":row.criteria.radius+" km"}</small>
 <div className={s.actions}><button type="button" className={s.primary} onClick={()=>onApply(row.criteria)} disabled={busy}>Zastosuj</button><button type="button" className={s.button} disabled={busy} onClick={()=>{const criteria=parseFavoriteCriteria(current);if(criteria&&window.confirm("Zastąpić ten zestaw bieżącymi filtrami?"))void save(state.filters.map(r=>r.id===row.id?{...r,criteria}:r));}}>Zastąp bieżącymi</button><button type="button" className={s.button} disabled={busy} onClick={()=>{if(window.confirm("Usunąć ten prywatny zestaw?"))void save(state.filters.filter(r=>r.id!==row.id));}}>Usuń</button></div></article>)}
 </>}
 </details>;
}
