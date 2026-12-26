"use client";
import {useState} from "react";
import styles from "./TenderLoop.module.css";
import {INDUSTRY_CATALOG,TENDER_INDUSTRIES,type Industry} from "@/lib/tenders/industries";
import {appendSupplyReply,buildSupplyPack,readSupplyBook,recipeSupplyLines,replyValidity,supplyCurrent,supplyDraft,SUPPLY_LINE_LIMIT,SUPPLY_PACK_LIMIT,SUPPLY_REPLY_LIMIT,type SupplyPack,type SupplySelection} from "@/lib/tenders/supply-requests";
import type {EstimateInput} from "@/lib/tenders/estimates";
import {costRecipeMatches} from "@/lib/tenders/cost-recipe";
import {localWarsawDate} from "@/lib/tenders/subcontractor-comparison";
type Props={input:EstimateInput;checklist:unknown;documentKey:string|null;revision:number;pending:number;canCreate:boolean;canReply:boolean;busy:boolean;now:number;onSave:(review:unknown)=>Promise<boolean>;onReply:(id:string,review:unknown)=>Promise<boolean>};
const css={width:"100%",minWidth:0,maxWidth:"100%"};
const previewId="00000000-0000-4000-8000-000000000001";
const blank={name:"",unit:"",required:"",purchased:"",basis:""};
const quantity=(n:number,u:string)=>n.toLocaleString("pl-PL",{maximumSignificantDigits:15})+" "+u;
const display=(s:string)=>s.length>95?s.slice(0,95)+"…":s;
function localDownload(text:string){
 const url=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="zapytanie-materialowe.txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function DraftText({pack,enabled}:{pack:SupplyPack;enabled:boolean}){
 const [copied,setCopied]=useState(false),[error,setError]=useState(false),draft=supplyDraft(pack);
 return <><label className={styles.field}>Treść szkicu (sprawdź przed udostępnieniem)<textarea readOnly value={draft} rows={8} style={css}/></label>
 <div className={styles.actions}><button type="button" className={styles.button} disabled={!enabled} onClick={async()=>{try{await navigator.clipboard.writeText(draft);setCopied(true);setError(false);}catch{setError(true);}}}>Kopiuj szkic</button><button type="button" className={styles.button} disabled={!enabled} onClick={()=>localDownload(draft)}>Pobierz TXT</button></div>{copied&&<small role="status">Skopiowano szkic.</small>}{error&&<small role="alert">Brak dostępu do schowka. Skopiuj tekst ręcznie.</small>}<small>Bez adresata, wewnętrznych cen, narzutów i wydajności. Niczego nie wysyłamy.</small></>;
}
function Composer({input,documentKey,busy,now,onSave}:{input:EstimateInput;documentKey:string;busy:boolean;now:number;onSave:Props["onSave"]}){
 const [name,setName]=useState(""),[industry,setIndustry]=useState<Industry|"">(""),[filter,setFilter]=useState(""),[rowId,setRowId]=useState(""),[manual,setManual]=useState(blank),[selected,setSelected]=useState<SupplySelection[]>([]),[confirmed,setConfirmed]=useState(false);
 const all=input.rows.filter(r=>r.applies_to.includes("full")&&r.quantity>0);
 const filtered=all.filter(r=>(r.label+" "+(r.reference??"")).toLocaleLowerCase("pl-PL").includes(filter.toLocaleLowerCase("pl-PL")));
 const list=filtered.slice(0,40),row=all.find(r=>r.id===rowId),recipe=row?recipeSupplyLines(row):[];
 function add(p:SupplySelection){if(selected.length>=SUPPLY_LINE_LIMIT||selected.some(s=>s.rowId===p.rowId&&s.materialIndex===p.materialIndex&&(s.materialIndex!==null||p.materialIndex!==null||s.name.trim().toLowerCase()===p.name.trim().toLowerCase()&&s.unit.trim().toLowerCase()===p.unit.trim().toLowerCase())))return;setSelected([...selected,p]);setConfirmed(false);setManual(blank);}
 const review={name,industry,revision:input.revision,documentKey,selections:selected,confirmed:true};
 const preview=buildSupplyPack(review,input,documentKey,previewId,new Date(now).toISOString(),previewId);
 const selectedLine=(p:SupplySelection)=>{const r=all.find(r=>r.id===p.rowId);return p.materialIndex===null?{name:p.name,unit:p.unit,required:p.required,purchased:p.purchased}:r?recipeSupplyLines(r).find(m=>m.materialIndex===p.materialIndex):undefined;};
 return <div className={styles.stack} style={{minWidth:0,overflowWrap:"anywhere"}}><p className={styles.notice}>Rewizja {input.revision} wariantu FULL. Wybierz konkretne składniki receptur lub ręcznie określ ilość materiału dla pozycji bez receptury. Nie traktujemy obmiaru pracy jako ilości materiału. Usługi i oferty podwykonawcze pozostają osobno. Ilości nie są agregowane między pozycjami.</p>
 {documentKey==="[]"&&<p className={styles.notice}>Brak zapisanych wersji dokumentów: sprawdź niezależnie źródła i parametry, zanim użyjesz szkicu.</p>}
 <label className={styles.field}>Nazwa paczki (wewnętrzna)<input maxLength={150} value={name} onChange={e=>{setName(e.target.value);setConfirmed(false);}}/></label>
 <label className={styles.field}>Branża<select style={css} value={industry} onChange={e=>{setIndustry(e.target.value as Industry|"");setConfirmed(false);}}><option value="">Wybierz branżę</option>{TENDER_INDUSTRIES.map(i=><option key={i} value={i}>{INDUSTRY_CATALOG[i]}</option>)}</select></label>
 <label className={styles.field}>Szukaj pozycji FULL<input value={filter} onChange={e=>{setFilter(e.target.value);setRowId("");setManual(blank);}}/></label>
 <label className={styles.field}>Pozycja FULL<select style={css} value={rowId} onChange={e=>{setRowId(e.target.value);setManual(blank);}}><option value="">Wybierz pozycję ({filtered.length} wyników)</option>{list.map(r=><option key={r.id} value={r.id}>{display(r.label+" · "+r.quantity+" "+r.unit+" · "+(r.reference??""))}</option>)}</select></label>
 {filtered.length>40&&<small>Widoczne 40 z {filtered.length} wyników. Zawęź wyszukiwanie.</small>}
 {row&&<article className={styles.listItem}><strong>{row.label}</strong><p>{row.reference||"Brak odwołania"} · obmiar robót {quantity(row.quantity,row.unit)}</p>
 {row.cost_recipe&&recipe.length>0&&recipe.length<row.cost_recipe.materials.length&&<p className={styles.notice}>Nie wszystkie składniki receptury mają prawidłowe ilości i dane. Widoczne {recipe.length}/{row.cost_recipe.materials.length}. Skoryguj pozostałe w kosztorysie.</p>}
 {recipe.length?recipe.map(m=><div className={styles.listItem} key={m.materialIndex}><strong>{m.name}</strong><p>Zapotrzebowanie {quantity(m.required,m.unit)} · zakup {quantity(m.purchased,m.unit)}</p><button className={styles.button} type="button" disabled={selected.length>=SUPPLY_LINE_LIMIT||selected.some(p=>p.rowId===row.id&&p.materialIndex===m.materialIndex)} onClick={()=>add({rowId:row.id,materialIndex:m.materialIndex!})}>Dodaj materiał z receptury</button></div>):row.cost_recipe?<p className={styles.notice}>{row.cost_recipe.materials.length===0&&costRecipeMatches(row.cost_recipe,row)?"Receptura nie przewiduje materiałów – zakres robocizny lub usług należy obsłużyć osobno.":"Nie można potwierdzić składników receptury. Najpierw skoryguj ją w kosztorysie."}</p>:<div className={styles.stack}><p>Brak receptury: wpisz ilości z projektu lub ręcznego zestawienia, nie przepisuj automatycznie obmiaru robót.</p>
 {(["name","unit","required","purchased","basis"] as const).map(k=><label className={styles.field} key={k}>{{name:"Materiał i parametry",unit:"Jednostka materiału",required:"Ilość potrzebna",purchased:"Ilość zakupowa do wyceny",basis:"Źródło ilości (wewnętrzne)"}[k]}<input maxLength={k==="basis"?300:k==="name"?150:30} type={k==="required"||k==="purchased"?"number":"text"} min="0.000001" step="any" value={manual[k]} onChange={e=>setManual({...manual,[k]:e.target.value})}/></label>)}
 <button className={styles.button} type="button" disabled={!manual.name.trim()||!manual.unit.trim()||!manual.basis.trim()||!manual.required||!manual.purchased||!(Number(manual.required)>=0.000001)||Number(manual.purchased)<Number(manual.required)||!Number.isFinite(Number(manual.purchased))||Number(manual.purchased)>1e12||selected.length>=SUPPLY_LINE_LIMIT} onClick={()=>add({rowId:row.id,materialIndex:null,name:manual.name.trim(),unit:manual.unit.trim(),required:Number(manual.required),purchased:Number(manual.purchased),basis:manual.basis.trim()})}>Dodaj ręcznie sprawdzony materiał</button></div>}
 </article>}
 <strong>{selected.length}/{SUPPLY_LINE_LIMIT} składników w paczce</strong>
 {selected.map((p,i)=>{const l=selectedLine(p),r=all.find(r=>r.id===p.rowId);return <div className={styles.listItem} key={i}><strong>{l?.name??"Nieustalony składnik"}</strong><p>{r?.label} · {r?.reference??"bez odwołania"} · {p.materialIndex===null?"ręczne ilości":"receptura"}</p>{l&&<p>{quantity(l.required,l.unit)} wymagane / {quantity(l.purchased,l.unit)} do zakupu</p>}<button type="button" className={styles.button} onClick={()=>{setSelected(selected.filter((_,index)=>index!==i));setConfirmed(false);}}>Usuń składnik</button></div>;})}
 {preview&&<><DraftText key={JSON.stringify(preview.lines)} pack={preview} enabled={confirmed&&!busy}/><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Potwierdzam parametry, rozłączność ilości, branżę i zakres paczki. Zapisuję metadane w przestrzeni firmy, bez wysyłania.</label><button className={styles.primary} type="button" disabled={!confirmed||busy} onClick={()=>void onSave(review)}>Zapisz szkic paczki</button></>}
 {!preview&&!!selected.length&&<p className={styles.notice}>Uzupełnij nazwę, branżę i prawidłowe ilości materiałów.</p>}
 </div>;
}
function ReplyForm({pack,busy,today,onReply}:{pack:SupplyPack;busy:boolean;today:string;onReply:Props["onReply"]}){
 const [open,setOpen]=useState(false),[supplier,setSupplier]=useState(""),[source,setSource]=useState(""),[received,setReceived]=useState(today),[expires,setExpires]=useState(""),[coverage,setCoverage]=useState<"full"|"partial"|"unknown">("unknown"),[scope,setScope]=useState(""),[amount,setAmount]=useState(""),[priceType,setPriceType]=useState<""|"net"|"gross">(""),[confirmed,setConfirmed]=useState(false);
 const review={supplier,source,received,expires:expires||null,coverage,scope,amount:amount.trim()?Number(amount):null,priceType:amount.trim()?priceType:null,confirmed};
 const valid=!!appendSupplyReply({schema:1,packs:[pack]},pack.id,review,previewId,today+"T00:00:00.000Z",previewId,today);
 function change<T>(fn:(x:T)=>void,x:T){fn(x);setConfirmed(false);}
 return <div className={styles.stack}><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij wpis odpowiedzi":"Odnotuj odpowiedź dostawcy"}</button>{open&&<>
 <label className={styles.field}>Dostawca<input maxLength={150} value={supplier} onChange={e=>change(setSupplier,e.target.value)}/></label>
 <label className={styles.field}>Źródło / numer otrzymanej oferty<input maxLength={300} value={source} onChange={e=>change(setSource,e.target.value)}/></label>
 <label className={styles.field}>Otrzymano<input type="date" max={today} value={received} onChange={e=>change(setReceived,e.target.value)}/></label>
 <label className={styles.field}>Ważna do (puste = nieustalone)<input type="date" value={expires} onChange={e=>change(setExpires,e.target.value)}/></label>
 <label className={styles.field}>Zakres odpowiedzi<select style={css} value={coverage} onChange={e=>change(setCoverage,e.target.value as typeof coverage)}><option value="unknown">Nieustalony</option><option value="full">Pełna paczka</option><option value="partial">Częściowa</option></select></label>
 <label className={styles.field}>Zakres, wyłączenia, dostawa i uwagi<textarea maxLength={500} value={scope} onChange={e=>change(setScope,e.target.value)}/></label>
 <label className={styles.field}>Kwota otrzymanej oferty PLN (opcjonalna)<input type="number" step="0.01" min="0.01" value={amount} onChange={e=>change(setAmount,e.target.value)}/></label>
 {!!amount&&<label className={styles.field}>Rodzaj kwoty<select style={css} value={priceType} onChange={e=>change(setPriceType,e.target.value as typeof priceType)}><option value="">Wybierz</option><option value="net">Netto</option><option value="gross">Brutto</option></select></label>}
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Sprawdziłem otrzymaną ofertę i potwierdzam zapis danych; cena kosztorysu się nie zmieni.</label>
 <button type="button" className={styles.primary} disabled={busy||!valid} onClick={async()=>{if(await onReply(pack.id,review)){setOpen(false);setSupplier("");setSource("");setScope("");setAmount("");setExpires("");setConfirmed(false);setPriceType("");setCoverage("unknown");setReceived(today);}}}>Zapisz odpowiedź</button></>}</div>;
}
export default function TenderSupplyRequests(props:Props){
 const {input,checklist,documentKey,revision,pending,canCreate,canReply,busy,now,onSave,onReply}=props;
 const [open,setOpen]=useState(false),book=readSupplyBook(checklist),today=localWarsawDate(new Date(now));
 const current=!!documentKey&&input.revision===revision&&revision>0&&!pending;
 return <section className={styles.panel} aria-label="Zapytania dostawcze" style={{minWidth:0,maxWidth:"100%",overflowWrap:"anywhere"}}><h3>Zapytania materiałowe do dostawców</h3><button className={styles.button} type="button" onClick={()=>setOpen(!open)}>{open?"Zamknij zapytania":"Otwórz zapytania"}</button>
 {open&&(book===null?<p role="alert">Historia zapytań wymaga naprawy. Nie nadpisano danych.</p>:<div className={styles.stack}>
 {canCreate&&current&&book.packs.length<SUPPLY_PACK_LIMIT&&documentKey?<Composer key={revision+":"+documentKey+":"+book.packs.length} input={input} documentKey={documentKey} busy={busy} now={now} onSave={onSave}/>:<p className={styles.notice}>Tworzenie szkicu wymaga zapisanej rewizji FULL, aktualnych dokumentów, rozpatrzenia wyjaśnień i dostępu do zapisu. Limit {SUPPLY_PACK_LIMIT} paczek.</p>}
 <h4>Zapisane paczki ({book.packs.length}/{SUPPLY_PACK_LIMIT})</h4>
 {[...book.packs].reverse().map(p=>{const active=supplyCurrent(p,revision,documentKey,pending);return <article key={p.id} className={styles.listItem}><strong>{p.name} · {INDUSTRY_CATALOG[p.industry]}</strong><p>{active?"Aktualne źródła i rewizja":"Historyczna – sprawdź ponownie przed wykorzystaniem"} · rew. {p.revision} · {p.lines.length} składników</p>
 {p.lines.map((l,i)=><div className={styles.listItem} key={i}><strong>{l.name} · {quantity(l.purchased,l.unit)} do zakupu</strong><small>{l.rowLabel} · {l.reference||"brak odwołania"} · {l.documentRevision||"wersja opisu nieustalona"} · {l.mode==="manual"?"ręcznie":"receptura"} · {l.basis}</small></div>)}
 <DraftText pack={p} enabled={active&&current&&canCreate&&!busy}/>
 <h4>Otrzymane odpowiedzi ({p.replies.length}/{SUPPLY_REPLY_LIMIT})</h4>{p.replies.map(r=><div className={styles.listItem} key={r.id}><strong>{r.supplier} · {replyValidity(r,today)}</strong><p>{r.received} · {r.expires??"ważność nieustalona"} · {{full:"pełna paczka",partial:"częściowa",unknown:"zakres nieustalony"}[r.coverage]}</p><p>{r.amount===null?"Cena nieustalona":r.amount.toLocaleString("pl-PL")+" PLN "+r.priceType} · {r.source}</p><small>{r.scope}</small></div>)}
 {canReply&&p.replies.length<SUPPLY_REPLY_LIMIT&&<ReplyForm pack={p} busy={busy} today={today} onReply={onReply}/>}
 </article>;})}
 </div>)}</section>;
}
