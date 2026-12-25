"use client";
import {useEffect,useState} from "react";
import {INDUSTRY_CATALOG,type TenderIndustry} from "@/lib/tenders/industries";
import {MAX_PERSONAL_PROFILES,parsePersonalProfiles,parsePersonalProfileState,type PersonalProfile,type PersonalProfileState,type ProfileMatch} from "@/lib/tenders/personal-profiles";
import TenderCpvProfileRules from "./TenderCpvProfileRules";
import TenderProfileQuality from "./TenderProfileQuality";
import type {ProfileRules} from "@/lib/tenders/cpv-profile-rules";
import s from "./TenderRotationSettings.module.css";
import styles from "./TenderPersonalProfiles.module.css";
import {PHASES,type Phase} from "./tender-loop-view";
type Preview={asOf:string;checked:number;total:number;radius:number;matches:ProfileMatch[];truncated:boolean};
type Data={state:PersonalProfileState;preview:Preview|null};
type Draft={revision:number;id:string|null;name:string;industries:TenderIndustry[];keywords:string;rules?:ProfileRules};
const empty:Draft={revision:0,id:null,name:"",industries:[],keywords:""};
const presets:{name:string;industries:TenderIndustry[]}[]=[{name:"Sanitarne i HVAC",industries:["sanitary","hvac"]},{name:"Roboty budowlane",industries:["construction"]},{name:"Elektryczne i światłowody",industries:["electrical","telecom"]},{name:"Drobne drogowe",industries:["small_road"]}];
function decode(value:unknown):Data {
 const d=value as Data;const state=parsePersonalProfileState(d?.state);if(!state)throw Error("Nieprawidłowe dane profili.");
 const preview=d.preview;
 if(preview&&(!Number.isSafeInteger(preview.checked)||!Number.isSafeInteger(preview.total)||!Array.isArray(preview.matches)))throw Error("Nieprawidłowy podgląd.");
 return {state,preview:preview??null};
}
export default function TenderPersonalProfiles({workspaceId,refreshToken,onSelect}:{workspaceId:string;refreshToken:number;onSelect:(id:string)=>void}){
 const [open,setOpen]=useState(false),[data,setData]=useState<Data|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[generation,setGeneration]=useState(0),[draft,setDraft]=useState<Draft|null>(null),[selected,setSelected]=useState<string|null>(null);
 const url="/api/company/tenders/personal-profiles?workspaceId="+encodeURIComponent(workspaceId);
 useEffect(()=>{if(!open)return;const controller=new AbortController();fetch(url,{signal:controller.signal,cache:"no-store"}).then(async r=>{const b=await r.json();if(!r.ok)throw Error(b.error??"Błąd odczytu.");const next=decode(b);if(!controller.signal.aborted){setData(next);setError("");}}).catch(e=>{if(!controller.signal.aborted){setError(e instanceof Error?e.message:"Błąd odczytu");}});return()=>controller.abort();},[open,url,generation,refreshToken]);
 const current=data?.state.profiles.find(p=>p.id===selected)??data?.state.profiles[0]??null,match=data?.preview?.matches.find(p=>p.id===current?.id);
 const count=data?.state.profiles.length??0;
 async function save(profiles:PersonalProfile[],keep:string|null){
  if(!data||busy)return;const valid=parsePersonalProfiles(profiles);if(!valid){setError("Sprawdź nazwy, branże, różne frazy i kompletność grup CPV. Każda grupa musi zawierać kod.");return;}
  setBusy(true);setError("");
  try{const r=await fetch("/api/company/tenders/personal-profiles",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,revision:data.state.revision,profiles:valid})});const b=await r.json();if(!r.ok)throw Error(b.error??"Błąd zapisu.");const next=decode(b);setData(next);setDraft(null);setSelected(keep);setGeneration(n=>n+1);}catch(e){setError(e instanceof Error?e.message:"Błąd zapisu.");}finally{setBusy(false);}
 }
 function edit(p:PersonalProfile){setDraft({revision:data?.state.revision??0,id:p.id,name:p.name,industries:p.industries,keywords:p.keywords.join("\n"),rules:p.rules});setError("");}
 return <details className={s.panel} onToggle={e=>setOpen(e.currentTarget.open)}><summary className={s.summary}><span><b>Moje profile przetargów</b><small>Niezależne branże, frazy i reguły CPV z jednego skanu</small></span><strong>{data?count+" / "+MAX_PERSONAL_PROFILES:"Prywatne"}</strong></summary>
 <p className={s.muted}>Profile są prywatne dla Twojego konta w tej firmie. Nie zmieniają ustawień skanera ani jego częstotliwości. Dopasowanie po tytule lub CPV nie potwierdza pełnego zakresu robót ani kwalifikacji. Podgląd obejmuje do 250 zapisanych spraw, nie zmienia głównej listy.</p>
 {error&&<p role="alert" className={s.error}>{error} <button type="button" className={s.button} disabled={busy} onClick={()=>setGeneration(n=>n+1)}>Odśwież</button></p>}
 {open&&!data&&!error&&<p role="status" className={s.muted}>Wczytuję profile…</p>}
 {data&&<>
 <div className={styles.profileTabs} aria-label="Profile osobiste">{data.state.profiles.map(p=><button type="button" key={p.id} aria-pressed={p.id===current?.id} onClick={()=>setSelected(p.id)} className={s.button}>{p.name}</button>)}<button type="button" className={s.primary} disabled={busy||count>=MAX_PERSONAL_PROFILES} onClick={()=>setDraft({...empty,revision:data.state.revision})}>+ Nowy profil</button></div>
 {!count&&!draft&&<div className={s.actions}>{presets.map(p=><button type="button" className={s.button} key={p.name} onClick={()=>setDraft({revision:data.state.revision,id:null,name:p.name,industries:p.industries,keywords:""})}>{p.name} +</button>)}</div>}
 {current&&<section className={styles.card}><div className={styles.heading}><div><b>{current.name}</b><small>{current.industries.map(i=>INDUSTRY_CATALOG[i]).join(" · ")}</small>{current.keywords.length>0&&<small>Frazy tytułu: {current.keywords.join(", ")}</small>}{current.rules&&<small>Reguły zakresu: {current.rules.scopeMode.toUpperCase()} · {current.rules.groups.map(g=>g.label+": "+g.codes.map(c=>c+(c.length<8?"*":"")).join(", ")).join(" | ")||"bez grup CPV"} · wykluczenia: {current.rules.excludeCpv.length+current.rules.excludeKeywords.length}</small>}</div><div className={s.actions}><button type="button" className={s.button} onClick={()=>edit(current)} disabled={busy}>Edytuj</button><button type="button" className={s.button} disabled={busy} onClick={()=>{if(window.confirm("Usunąć wyłącznie ten prywatny profil?"))void save(data.state.profiles.filter(p=>p.id!==current.id),null);}}>Usuń</button></div></div>
 {data.preview?<><p className={s.muted}>Dopasowania w sprawdzonych {data.preview.checked} z {data.preview.total} otwartych i lokalnych zapisanych spraw · do {data.preview.radius} km · {new Date(data.preview.asOf).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"short",timeStyle:"short"})}. {data.preview.truncated?"Podgląd częściowy; liczba dopasowań nie jest globalna.": "Podgląd pełnego bieżącego zbioru lokalnego."}</p>{match?<><b>Dopasowania w podglądzie: {match.matchedCount}</b>{current.rules&&<small>CPV do weryfikacji: {match.unknownCount??0} · wykluczenia: {match.excludedCount??0}</small>}{match.matches.length===0&&<p className={s.muted}>Nie znaleziono dopasowań według reguł profilu.</p>}<div className={styles.list}>{match.matches.map(r=><article key={r.id} className={styles.row}><div><b>{r.title}</b><small>{PHASES[r.status as Phase]??"Etap nieustalony"} · {r.work_location??"Miejsce weryfikowane"} · {r.location_bucket==="inside"?"w promieniu":r.location_bucket==="mixed"?"częściowo w promieniu":"granica promienia"}</small><small>{r.reason}{r.matchedCodes?.length?" · CPV: "+r.matchedCodes.join(", "):""}</small><small>Oferty: {new Date(r.offer_deadline).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"})}</small></div><button type="button" className={s.button} onClick={()=>onSelect(r.id)}>Otwórz</button></article>)}</div>{match.matchedCount>match.matches.length&&<small>Pokazano {match.matches.length} najbliższych terminów.</small>}</>:null}</>:<p className={s.muted}>Podgląd pojawi się po odczycie zapisanych spraw.</p>}
 <TenderProfileQuality key={workspaceId+":"+current.id} workspaceId={workspaceId} profile={current} onSelect={onSelect}/>
 </section>}
 {draft&&<form className={s.form} onSubmit={e=>{e.preventDefault();if(draft.revision!==data.state.revision){setError("Profil zmienił się w innej sesji. Anuluj edycję i otwórz ponownie.");return;}const p={id:draft.id??crypto.randomUUID(),name:draft.name,industries:draft.industries,keywords:draft.keywords.split(/\n/).map(x=>x.trim()).filter(Boolean),...(draft.rules?{rules:{...draft.rules,excludeKeywords:draft.rules.excludeKeywords.map(x=>x.trim()).filter(Boolean)}}:{})};void save(draft.id?data.state.profiles.map(x=>x.id===p.id?p:x):[...data.state.profiles,p],p.id);}}>
 <label className={s.field}>Nazwa profilu<input value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} required maxLength={60}/></label>
 <fieldset><legend>Branże (co najmniej jedna)</legend><div className={s.options}>{Object.entries(INDUSTRY_CATALOG).map(([id,label])=><label key={id}><input type="checkbox" checked={draft.industries.includes(id as TenderIndustry)} onChange={e=>setDraft({...draft,industries:e.target.checked?[...draft.industries,id as TenderIndustry]:draft.industries.filter(i=>i!==id)})}/>{label}</label>)}</div></fieldset>
 <label className={s.field}>Frazy dodatkowe (opcjonalnie, jedna na wiersz)<textarea rows={3} maxLength={960} value={draft.keywords} onChange={e=>setDraft({...draft,keywords:e.target.value})}/></label>
 <TenderCpvProfileRules value={draft.rules} onChange={rules=>setDraft({...draft,rules})}/><div className={s.actions}><button className={s.primary} disabled={busy||!draft.industries.length}>Zapisz profil</button><button type="button" className={s.button} disabled={busy} onClick={()=>setDraft(null)}>Anuluj</button></div></form>}
 </>}
 </details>;
}
