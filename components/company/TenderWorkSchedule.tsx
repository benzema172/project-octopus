"use client";
import {useMemo,useState} from "react";
import styles from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
import {attachWorkTask,buildWorkPlan,readWorkBook,solveWorkPlan,workPlanCurrent,workTaskDuration,WORK_PLAN_LIMIT,WORK_TASK_LIMIT,WORK_ROW_LIMIT,type WorkPlan,type WorkTaskInput} from "@/lib/tenders/work-schedule";
import type {EstimateInput} from "@/lib/tenders/estimates";
import {validPurchaseDate} from "@/lib/tenders/material-purchase-basis";

const css={width:"100%",maxWidth:"100%",minWidth:0};
const previewId="00000000-0000-4000-8000-000000000001";
const weekNames=["Ndz","Pon","Wt","Śr","Czw","Pt","Sob"];
const modeNames={labor:"Roboczogodziny zapisanej pozycji",production:"Ręcznie potwierdzona wydajność brygady",manual:"Ręcznie potwierdzony czas"};
const n=(x:number)=>x.toLocaleString("pl-PL",{maximumFractionDigits:2});
const download=(x:unknown,name:string)=>{const u=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
type Props={input:EstimateInput;checklist:unknown;documentKey:string|null;revision:number;pending:number;current:boolean;canPlan:boolean;busy:boolean;now:number;onSave:(review:unknown)=>Promise<boolean>;onRow?:(id:string)=>void};
type Draft=Omit<WorkTaskInput,"crew"|"hours"|"rate"|"days">&{crew:string;hours:string;rate:string;days:string};
const asDraft=(t:WorkTaskInput):Draft=>({...t,crew:String(t.crew),hours:String(t.hours),rate:t.rate===null?"":String(t.rate),days:t.days===null?"":String(t.days)});
const fresh=(id:string):Draft=>({id,name:"",rowIds:[],after:[],mode:"labor",crew:"",hours:"",rate:"",days:"",basis:""});
const numeric=(s:string)=>s.trim()===""?NaN:Number(s);
function makeTask(d:Draft):WorkTaskInput{return {...d,crew:numeric(d.crew),hours:numeric(d.hours),rate:d.mode==="production"?numeric(d.rate):null,days:d.mode==="manual"?numeric(d.days):null};}

function TaskEditor({initial,input,tasks,onSave,onCancel}:{initial:Draft;input:EstimateInput;tasks:WorkTaskInput[];onSave:(t:WorkTaskInput)=>void;onCancel:()=>void}){
 const [draft,setDraft]=useState(initial),[query,setQuery]=useState(""),[selected,setSelected]=useState("");
 const used=new Set(tasks.filter(t=>t.id!==draft.id).flatMap(t=>t.rowIds));
 const full=input.rows.filter(r=>r.applies_to.includes("full")&&r.quantity>0);
 const candidates=full.filter(r=>!used.has(r.id)&&!draft.rowIds.includes(r.id)&&(r.label+" "+(r.reference??"")).toLocaleLowerCase("pl-PL").includes(query.toLocaleLowerCase("pl-PL")));
 const task=makeTask(draft),attached=attachWorkTask(task,input),duration=attached?workTaskDuration(attached):null;
 const patch=(p:Partial<Draft>)=>setDraft(old=>({...old,...p}));
 return <div className={styles.listItem} style={{minWidth:0,overflowWrap:"anywhere"}}><h4>{tasks.some(t=>t.id===draft.id)?"Edytuj aktywność":"Dodaj aktywność"}</h4>
 <label className={styles.field}>Nazwa aktywności<input maxLength={150} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
 <label className={styles.field}>Podstawa czasu<select style={css} value={draft.mode} onChange={e=>patch({mode:e.target.value as Draft["mode"],rate:"",days:""})}>{Object.entries(modeNames).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
 <label className={styles.field}>Szukaj pozycji robót FULL<input value={query} onChange={e=>{setQuery(e.target.value);setSelected("");}}/></label>
 <label className={styles.field}>Powiązana pozycja<select style={css} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Wybierz ({candidates.length} wyników)</option>{candidates.slice(0,40).map(r=><option key={r.id} value={r.id}>{r.label.slice(0,100)} · {n(r.quantity)} {r.unit} · {r.reference??""}</option>)}</select></label>
 {candidates.length>40&&<small>Widoczne 40 wyników; zawęź wyszukiwanie.</small>}
 <button type="button" className={styles.button} disabled={!selected||draft.rowIds.length>=WORK_ROW_LIMIT||draft.mode==="production"&&draft.rowIds.length>0} onClick={()=>{patch({rowIds:[...draft.rowIds,selected]});setSelected("");}}>Powiąż pozycję FULL</button>
 <small>{draft.rowIds.length}/{WORK_ROW_LIMIT} pozycji. Każda pozycja może występować tylko w jednej aktywności. Dla czasu ręcznego można dodać także przerwę technologiczną bez obmiaru.</small>
 {draft.rowIds.map(id=>{const r=full.find(r=>r.id===id);return <div className={styles.listItem} key={id}><strong>{r?.label??"Pozycja nieaktualna"}</strong><p>{r? n(r.quantity)+" "+r.unit+" · "+(r.reference??"brak odwołania"):"Usuń lub zastąp źródło"}{r?.pricing_state==="confirmed"&&r.labor_hours>0?" · "+n(r.labor_hours)+" r-g/j.m.":" · r-g niepotwierdzone"}</p><button className={styles.button} type="button" onClick={()=>patch({rowIds:draft.rowIds.filter(r=>r!==id)})}>Odłącz pozycję</button></div>;})}
 <div className={s.grid}><label className={styles.field}>Liczba osób w brygadzie<input type="number" min={0} step={1} value={draft.crew} onChange={e=>patch({crew:e.target.value})}/></label><label className={styles.field}>Godzin pracy na osobę dziennie<input type="number" min={0} max={24} step="any" value={draft.hours} onChange={e=>patch({hours:e.target.value})}/></label></div>
 {draft.mode==="production"&&<label className={styles.field}>Wydajność całej brygady na dzień (w jednostce wybranej pozycji)<input type="number" min="0.000001" step="any" value={draft.rate} onChange={e=>patch({rate:e.target.value})}/></label>}
 {draft.mode==="manual"&&<label className={styles.field}>Czas w dniach roboczych<input type="number" min={1} step={1} value={draft.days} onChange={e=>patch({days:e.target.value})}/></label>}
 <small>0 osób i 0 godzin tylko przy ręcznie opisanej przerwie/czekaniu, np. dojrzewanie betonu. Plan rezerwuje pełną brygadę, również w ostatnim dniu.</small>
 <label className={styles.field}>Podstawa czasu i założenia (wymagana)<input maxLength={300} value={draft.basis} onChange={e=>patch({basis:e.target.value})}/></label>
 <fieldset style={{minWidth:0,border:0,padding:0}}><legend>Poprzedniki – rozpoczęcie po zakończeniu</legend>{tasks.filter(t=>t.id!==draft.id).map(t=><label key={t.id} style={{display:"block",overflowWrap:"anywhere"}}><input type="checkbox" checked={draft.after.includes(t.id)} onChange={e=>patch({after:e.target.checked?[...draft.after,t.id]:draft.after.filter(id=>id!==t.id)})}/> {t.name}</label>)}</fieldset>
 {duration?<p role="status">Czas: {duration.days} dni roboczych{duration.calculatedHours!==null?" · "+n(duration.calculatedHours)+" r-g":""} · rezerwacja {n(duration.reservedHoursPerDay)} r-g/dzień.</p>:<p className={styles.notice}>Uzupełnij zakres, brygadę i zweryfikowaną podstawę czasu. Tryb r-g wymaga dodatnich, potwierdzonych r-g każdej pozycji; wydajność tylko jednej pozycji.</p>}
 <div className={styles.actions}><button type="button" className={styles.primary} disabled={!duration} onClick={()=>onSave(task)}>Zapisz aktywność</button><button type="button" className={styles.button} onClick={onCancel}>Anuluj</button></div>
 </div>;
}
function ScheduleView({plan,onRow}:{plan:WorkPlan;onRow?:Props["onRow"]}){
 const result=useMemo(()=>solveWorkPlan(plan),[plan]),[loadPage,setLoadPage]=useState(0);
 if(!result.ok)return <p role="alert">{result.error}</p>;
 const dayLimit=30,page=Math.min(loadPage,Math.max(0,Math.ceil(result.load.length/dayLimit)-1));
 return <div className={styles.stack} style={{minWidth:0,overflowWrap:"anywhere"}}><div className={s.grid}>{([["Dni robocze",result.totalDays],["Początek",result.startsOn],["Koniec",result.finishesOn],["Ścieżka krytyczna",result.tasks.filter(t=>t.critical).length+" akt."],["Szczyt osób",result.peakWorkers],["Dni ponad limit",plan.capacity===null?"Nieustalony":result.overCapacityDays],["Przypisane pozycje",result.assignedRows+"/"+plan.fullRowCount]] as const).map(([label,v])=><div key={label} className={s.costTile}><small>{label}</small><strong>{v}</strong></div>)}</div>
 {plan.target&&<p className={styles.notice}>Cel końcowy: {plan.target}. {result.targetMet?"Plan mieści się w podanym celu.":"Plan przekracza podany cel."}</p>}
 {result.unassignedRows>0&&<p className={styles.notice}>Plan częściowy: {result.unassignedRows} pozycji FULL bez przypisania. Nie jest to potwierdzenie całkowitego czasu realizacji.</p>}
 <p>Kalendarz pracy: {plan.weekdays.map(d=>weekNames[d]).join(", ")} · wyłączenia: {plan.excluded.join(", ")||"nie wskazano"} · limit osób: {plan.capacity??"nieustalony"}.</p>
 <p>Ścieżka krytyczna wynika z zależności, bez automatycznego bilansowania zasobów. {result.overCapacityDays?"Przeciążenie wymaga ręcznego przestawienia robót.":"Limit pracowników nie gwarantuje dostępności ekip, sprzętu ani dostaw."}</p>
 <h4>Wykres Gantta (dni robocze)</h4>
 {result.tasks.map(t=><article key={t.task.id} className={styles.listItem}><strong>{t.task.name} · {t.critical?"krytyczna":"zapas "+t.float+" dni"}</strong><p>{t.startsOn} → {t.finishesOn} · {t.days} dni · {modeNames[t.task.mode]} · {t.task.crew} osób × {n(t.task.hours)} h/dzień</p>
 <div role="img" aria-label={t.task.name+": od dnia "+(t.earlyStart+1)+" do "+t.earlyFinish+", "+(t.critical?"krytyczna":"rezerwa "+t.float+" dni")} style={{height:16,background:"#69778a30",borderRadius:5,position:"relative"}}><div style={{position:"absolute",left:(t.earlyStart/result.totalDays*100)+"%",width:(t.days/result.totalDays*100)+"%",height:"100%",borderRadius:4,background:t.critical?"#c6414d":"#397cba"}}/></div>
 <small>Wcześnie {t.earlyStart+1}–{t.earlyFinish}, najpóźniej {t.lateStart+1}–{t.lateFinish} · {t.task.basis}</small>
 <details><summary>Źródła ({t.task.sources.length}) i zależności</summary><p>Po: {t.task.after.map(id=>plan.tasks.find(a=>a.id===id)?.name??id).join(", ")||"bez poprzednika"}</p>{t.task.sources.map(r=><div key={r.id}><p>{r.label} · {n(r.quantity)} {r.unit} · {r.reference||"brak odwołania"} · {r.documentRevision||"nieustalona wersja opisu"}</p>{onRow&&<button className={styles.button} type="button" onClick={()=>onRow(r.id)}>Przejdź do pozycji</button>}</div>)}</details></article>)}
 <h4>Obciążenie brygad – pełna rezerwacja na dzień</h4>
 <div className={styles.stack}>{result.load.slice(page*dayLimit,(page+1)*dayLimit).map(l=><div key={l.date} className={styles.listItem}><strong>{l.date} · {l.workers} osób · {n(l.reservedHours)} r-g{l.overCapacity?" · ponad limit":""}</strong><div role="img" aria-label={String(l.workers)+" osób"} style={{height:9,background:"#69778a30",borderRadius:5}}><div style={{height:"100%",borderRadius:5,width:(l.workers/Math.max(1,result.peakWorkers,plan.capacity??0)*100)+"%",background:l.overCapacity?"#c6414d":"#248a74"}}/></div></div>)}</div>
 {result.load.length>dayLimit&&<div className={styles.actions}><button className={styles.button} type="button" disabled={!page} onClick={()=>setLoadPage(page-1)}>← Obciążenie</button><small>{page+1}/{Math.ceil(result.load.length/dayLimit)}</small><button className={styles.button} type="button" disabled={(page+1)*dayLimit>=result.load.length} onClick={()=>setLoadPage(page+1)}>Obciążenie →</button></div>}
 </div>;
}
function Composer({input,documentKey,current,busy,now,onSave,onRow,initial}:{input:EstimateInput;documentKey:string;current:boolean;busy:boolean;now:number;onSave:Props["onSave"];onRow?:Props["onRow"];initial?:WorkPlan}){
 const [name,setName]=useState(initial?.name??""),[start,setStart]=useState(initial?.start??""),[target,setTarget]=useState(initial?.target??""),[weekdays,setWeekdays]=useState(initial?.weekdays??[1,2,3,4,5]),[excluded,setExcluded]=useState(initial?.excluded??[]),[exclusion,setExclusion]=useState(""),[capacity,setCapacity]=useState(initial?.capacity===null||initial?.capacity===undefined?"":String(initial.capacity));
 const [tasks,setTasks]=useState<WorkTaskInput[]>(initial?.tasks.map(({sources,...t})=>{void sources;return t;})??[]),[editing,setEditing]=useState<Draft|null>(null),[confirmed,setConfirmed]=useState(false),[previewOpen,setPreviewOpen]=useState(false);
 const review=useMemo(()=>({name,start,target:target||null,weekdays,excluded,capacity:capacity.trim()?Number(capacity):null,tasks,revision:input.revision,documentKey,confirmed:true}),[name,start,target,weekdays,excluded,capacity,tasks,input.revision,documentKey]);
 const built=useMemo(()=>buildWorkPlan(review,input,documentKey,previewId,new Date(now).toISOString(),previewId),[review,input,documentKey,now]);
 const change=<T,>(set:(v:T)=>void,value:T)=>{set(value);setConfirmed(false);};
 return <div className={styles.stack} style={{minWidth:0,overflowWrap:"anywhere"}}><p className={styles.notice}>Harmonogram robót po podjęciu decyzji o realizacji, z zapisanej rewizji FULL {input.revision}. Nie zmienia terminów ofert, kalendarza ani kosztorysu. Ustaw rzeczywisty początek, kalendarz i ograniczenia; święta nie są automatycznie wyłączane.</p>
 {documentKey==="[]"&&<p className={styles.notice}>Brak zapisanych wersji dokumentów: sprawdź zakres i rzeczywisty termin umowy niezależnie.</p>}
 <label className={styles.field}>Nazwa planu<input maxLength={150} value={name} onChange={e=>change(setName,e.target.value)}/></label>
 <div className={s.grid}><label className={styles.field}>Początek robót<input type="date" value={start} onChange={e=>change(setStart,e.target.value)}/></label><label className={styles.field}>Cel zakończenia (opcjonalny)<input type="date" min={start} value={target} onChange={e=>change(setTarget,e.target.value)}/></label></div>
 <fieldset style={{minWidth:0,border:0,padding:0}}><legend>Dni pracy w tygodniu</legend><div className={styles.actions}>{[1,2,3,4,5,6,0].map(d=><label key={d}><input type="checkbox" checked={weekdays.includes(d)} onChange={e=>change(setWeekdays,e.target.checked?[...weekdays,d]:weekdays.filter(x=>x!==d))}/> {weekNames[d]}</label>)}</div></fieldset>
 <label className={styles.field}>Wyłączony dzień (np. święto, przerwa)<input type="date" min={start} value={exclusion} onChange={e=>setExclusion(e.target.value)}/></label><button className={styles.button} type="button" disabled={!validPurchaseDate(exclusion)||!start||exclusion<start||excluded.includes(exclusion)||excluded.length>=100} onClick={()=>{change(setExcluded,[...excluded,exclusion].sort());setExclusion("");}}>Dodaj dzień wolny</button>
 {excluded.map(d=><div className={styles.actions} key={d}><span>{d}</span><button className={styles.button} type="button" onClick={()=>change(setExcluded,excluded.filter(x=>x!==d))}>Usuń dzień</button></div>)}
 <label className={styles.field}>Limit dostępnych osób na dzień (opcjonalny)<input type="number" min={1} max={1000} step={1} value={capacity} onChange={e=>change(setCapacity,e.target.value)}/></label>
 <h4>Aktywności ({tasks.length}/{WORK_TASK_LIMIT})</h4>
 {tasks.map(t=>{const a=attachWorkTask(t,input),duration=a&&workTaskDuration(a);return <div className={styles.listItem} key={t.id}><strong>{t.name} · {duration?duration.days+" dni":"czas nieustalony"}</strong><p>{t.rowIds.length} pozycji · {t.crew} osób · po: {t.after.map(id=>tasks.find(x=>x.id===id)?.name??"brak").join(", ")||"bez poprzednika"}</p><div className={styles.actions}><button type="button" className={styles.button} disabled={!!editing} onClick={()=>{setEditing(asDraft(t));setConfirmed(false);}}>Edytuj aktywność</button><button type="button" className={styles.button} disabled={!!editing||tasks.some(other=>other.after.includes(t.id))} onClick={()=>change(setTasks,tasks.filter(x=>x.id!==t.id))}>Usuń aktywność</button></div>{tasks.some(other=>other.after.includes(t.id))&&<small>Najpierw odłącz zależności następców.</small>}</div>;})}
 {!editing&&<button type="button" className={styles.button} disabled={tasks.length>=WORK_TASK_LIMIT} onClick={()=>{setEditing(fresh(crypto.randomUUID()));setConfirmed(false);}}>Dodaj aktywność</button>}
 {editing&&<TaskEditor key={editing.id} initial={editing} input={input} tasks={tasks} onSave={t=>{const next=tasks.some(x=>x.id===t.id)?tasks.map(x=>x.id===t.id?t:x):[...tasks,t];change(setTasks,next);setEditing(null);}} onCancel={()=>setEditing(null)}/>}
 {!editing&&!!tasks.length&&(!built.ok?<p role="alert">{built.error}</p>:<>
 <button type="button" className={styles.button} onClick={()=>setPreviewOpen(!previewOpen)}>{previewOpen?"Zamknij podgląd harmonogramu":"Pokaż harmonogram i obciążenie"}</button>
 {previewOpen&&<ScheduleView plan={built.plan} onRow={onRow}/>}
 <label><input type="checkbox" checked={confirmed} disabled={!current||busy||!previewOpen} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam zakres, czasy, kalendarz, zależności, obciążenie oraz ewentualne nieprzypisane pozycje i odstępstwa od celu. Zapiszę plan w przestrzeni firmy.</label>
 <div className={styles.actions}><button className={styles.primary} type="button" disabled={!confirmed||busy||!current||!previewOpen} onClick={async()=>{if(await onSave(review))setConfirmed(false);}}>Zapisz harmonogram</button><button className={styles.button} type="button" disabled={!confirmed||!current||!previewOpen} onClick={()=>download({plan:built.plan,result:built.result,limitation:"Lokalny podgląd, nie zapis serwera."},"harmonogram-roboczy.json")}>Pobierz podgląd JSON</button></div>
 </>)}
 </div>;
}
export default function TenderWorkSchedule(props:Props){
 const {input,checklist,documentKey,revision,pending,current,canPlan,busy,now,onSave,onRow}=props,[open,setOpen]=useState(false),[selected,setSelected]=useState<string|null>(null),[copy,setCopy]=useState<string|null>(null);
 const book=useMemo(()=>readWorkBook(checklist),[checklist]),valid=!!documentKey&&input.revision===revision&&revision>0&&!pending&&current,selectedPlan=book?.plans.find(p=>p.id===selected),copyPlan=book?.plans.find(p=>p.id===copy);
 return <section className={styles.panel} aria-label="Harmonogram robót" style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}><h3>Harmonogram robót z kosztorysu</h3><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij harmonogram":"Otwórz harmonogram robót"}</button>
 {open&&(book===null?<p role="alert">Historia harmonogramów wymaga naprawy. Nie nadpisano danych.</p>:<div className={styles.stack}><h4>Zapisane plany ({book.plans.length}/{WORK_PLAN_LIMIT})</h4>
 {[...book.plans].reverse().map(p=><article className={styles.listItem} key={p.id}><strong>{p.name} · rew. {p.revision}</strong><p>{workPlanCurrent(p,revision,documentKey,pending)?"Zgodna rewizja i zestaw dokumentów":"Historyczny / do ponownej weryfikacji"} · {p.tasks.length} aktywności</p><div className={styles.actions}><button type="button" className={styles.button} onClick={()=>setSelected(selected===p.id?null:p.id)}>Pokaż zapisany plan</button>{canPlan&&valid&&book.plans.length<WORK_PLAN_LIMIT&&<button type="button" className={styles.button} onClick={()=>setCopy(p.id)}>Użyj jako wzór</button>}</div></article>)}
 {selectedPlan&&<article className={styles.listItem}><h4>{selectedPlan.name}</h4><p>Wersja zapisana, dzień {selectedPlan.recordedAt.slice(0,10)}. Nie zmieniamy historycznego wyniku.</p><ScheduleView key={selectedPlan.id} plan={selectedPlan} onRow={valid&&workPlanCurrent(selectedPlan,revision,documentKey,pending)?onRow:undefined}/><button type="button" className={styles.button} onClick={()=>download({plan:selectedPlan,result:solveWorkPlan(selectedPlan)},"harmonogram-zapisany-v"+selectedPlan.revision+".json")}>Pobierz zapisany harmonogram JSON</button></article>}
 {canPlan&&valid&&documentKey&&book.plans.length<WORK_PLAN_LIMIT?<><h4>{copyPlan?"Nowy plan na podstawie wzoru – sprawdź aktualne dane":"Nowy plan robót"}</h4>{copyPlan&&<button type="button" className={styles.button} onClick={()=>setCopy(null)}>Zacznij od pustego planu</button>}<Composer key={revision+":"+documentKey+":"+book.plans.length+":"+(copy??"new")} input={input} documentKey={documentKey} current={valid} busy={busy} now={now} onSave={onSave} onRow={onRow} initial={copyPlan}/></>:<p className={styles.notice}>Tworzenie planu ograniczone do aktualnej zapisanej rewizji, rozpatrzonych wyjaśnień i dostępu do zapisu. Limit {WORK_PLAN_LIMIT} planów; historia pozostaje dostępna.</p>}
 </div>)}</section>;
}
