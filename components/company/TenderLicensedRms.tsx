"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {RMS_FILE_BYTES,RMS_TYPES,RMS_UNITS,RMS_HEADER,admitRmsBatch,comparableRms,findRms,licenseCurrent,quarter,readRmsMeta,type RmsBatch,type RmsBook,type RmsCandidate,type RmsType} from "@/lib/tenders/licensed-rms";
import {loadRmsRecord,rmsKey,rmsScope,sealRmsBook,storeRmsRecord,unsealRmsBook} from "@/lib/tenders/licensed-rms-vault";
import {originalDigest} from "@/lib/tenders/local-originals";
import base from "./TenderLoop.module.css";
import s from "./TenderEstimate.module.css";
const emptyBook=():RmsBook=>({schema:1,batches:[]});
const amount=(p:number,c:string)=>new Intl.NumberFormat("pl-PL",{style:"currency",currency:c,minimumFractionDigits:2,maximumFractionDigits:6}).format(p/1e6);
const typedLabels={R:"R · robocizna",M:"M · materiały",S:"S · sprzęt"} as const;
type Session={key:CryptoKey;salt:ArrayBuffer;rev:number;book:RmsBook};
const candidateId=(c:RmsCandidate)=>c.batch.sha256+":"+c.line.row;
export default function TenderLicensedRms({workspaceId,userId}:{workspaceId:string;userId:string}){
 const scope=rmsScope(userId,workspaceId);
 const [book,setBook]=useState<RmsBook|null>(null),[pass,setPass]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [file,setFile]=useState<File|null>(null),[decimal,setDecimal]=useState<"comma"|"dot">("comma"),[draft,setDraft]=useState<RmsBatch|null>(null),[review,setReview]=useState(false);
 const [query,setQuery]=useState(""),[type,setType]=useState<RmsType>("M"),[unit,setUnit]=useState("m²"),[selected,setSelected]=useState("");
 const sess=useRef<Session|null>(null),channel=useRef<BroadcastChannel|null>(null),generation=useRef(0),working=useRef(false);
 function lock(){generation.current++;sess.current=null;setBook(null);setPass("");setFile(null);setDraft(null);setReview(false);setSelected("");setQuery("");}
 useEffect(()=>{
  generation.current++;
  if(typeof BroadcastChannel==="undefined")return ()=>{generation.current++;sess.current=null;};
  const c=new BroadcastChannel("octopus-tender-rms-v1");channel.current=c;c.onmessage=e=>{if(e.data===scope){generation.current++;sess.current=null;setBook(null);setPass("");setFile(null);setDraft(null);setReview(false);setSelected("");setQuery("");setNotice("Zmieniono rejestr w innej karcie. Odblokuj ponownie.");}};
  // The latest generation must be invalidated at unmount, not the one captured at mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return ()=>{c.close();channel.current=null;generation.current++;sess.current=null;};
 },[scope]);
 async function task(fn:(stamp:number)=>Promise<void>){if(working.current)return;working.current=true;setBusy(true);setError("");setNotice("");const stamp=generation.current;try{await fn(stamp);}catch(e){if(stamp===generation.current)setError(e instanceof Error?e.message:"Błąd lokalnego rejestru.");}finally{working.current=false;setBusy(false);}}
 async function unlock(e:FormEvent){e.preventDefault();await task(async stamp=>{const record=await loadRmsRecord(scope),salt=record?.salt??crypto.getRandomValues(new Uint8Array(16)).buffer,key=await rmsKey(pass,salt);const next=record?await unsealRmsBook(record,scope,key):emptyBook();if(stamp!==generation.current)return;sess.current={book:next,key,salt,rev:record?.rev??0};setBook(next);setPass("");});}
 async function prepare(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=new FormData(e.currentTarget),chosen=file;
  const val=(k:string)=>String(form.get(k)??"").trim();
  const meta=readRmsMeta({source:val("source"),edition:val("edition"),region:val("region"),asOf:val("asOf"),currency:val("currency"),basis:val("basis"),licenseRef:val("licenseRef"),validUntil:val("validUntil")||null,attested:form.get("attested")==="on"});
  setDraft(null);setReview(false);
  await task(async stamp=>{
   const live=sess.current;if(!live||!chosen||!meta||!licenseCurrent(meta)||chosen.size<1||chosen.size>RMS_FILE_BYTES||chosen.name.length>150||/[\\/:]/u.test(chosen.name))throw Error("Wybierz plik do 2 MiB i podaj pełne potwierdzone metadane aktualnego uprawnienia.");
   const bytes=await chosen.arrayBuffer();if(bytes.byteLength!==chosen.size)throw Error("Nie potwierdzono rozmiaru pliku.");
   let result:{sheet:string|null;rows:RmsBatch["rows"]};
   if(/\.csv$/i.test(chosen.name)){const {parseRmsCsv}=await import("@/lib/tenders/licensed-rms");result={sheet:null,rows:parseRmsCsv(bytes,decimal)};}
   else if(/\.xlsx$/i.test(chosen.name)){const {parseRmsXlsx}=await import("@/lib/tenders/licensed-rms-xlsx");result=await parseRmsXlsx(bytes,decimal);}
   else throw Error("Wybierz CSV UTF-8 lub XLSX.");
   const preview:RmsBatch={schema:1,sha256:await originalDigest(bytes),name:chosen.name,sheet:result.sheet,meta,rows:result.rows,importedAt:new Date().toISOString()};
   admitRmsBatch(live.book,preview);
   if(stamp===generation.current){setDraft(preview);setFile(null);setNotice("Odczytano plik lokalnie. Sprawdź podgląd przed zapisaniem.");}
  });
 }
 async function persist(next:RmsBook,stamp:number){const live=sess.current;if(!live||stamp!==generation.current)throw Error("Zablokowany rejestr.");const record=await sealRmsBook(scope,next,live.rev+1,live.salt,live.key);if(stamp!==generation.current)throw Error("Rejestr zmienił się.");await storeRmsRecord(record,live.rev);channel.current?.postMessage(scope);if(stamp===generation.current){sess.current={...live,book:next,rev:record.rev};setBook(next);setSelected("");}}
 async function save(){const preview=draft;if(!preview||!review)return;await task(async stamp=>{const live=sess.current;if(!live)throw Error("Zablokowany rejestr.");await persist(admitRmsBatch(live.book,preview),stamp);if(stamp===generation.current){setDraft(null);setReview(false);setNotice("Zapisano szyfrowane pozycje lokalnie. Kosztorys nie został zmieniony.");}});}
 async function remove(b:RmsBatch){if(!window.confirm("Usunąć wyłącznie lokalny katalog "+b.meta.source+" / "+b.meta.edition+"? Oryginalny plik nie zostanie zmieniony."))return;await task(async stamp=>{const live=sess.current;if(!live)throw Error("Zablokowany rejestr.");await persist({schema:1,batches:live.book.batches.filter(x=>x.sha256!==b.sha256)},stamp);if(stamp===generation.current){setDraft(null);setReview(false);setNotice("Usunięto lokalną kopię.");}});}
 const candidates=book?findRms(book,query,type,unit):[],chosen=candidates.find(c=>candidateId(c)===selected);
 const prior=book&&chosen?book.batches.flatMap(batch=>batch.rows.filter(line=>comparableRms(chosen,{batch,line})&&batch.meta.asOf<chosen.batch.meta.asOf).map(line=>({batch,line}))).sort((a,b)=>b.batch.meta.asOf.localeCompare(a.batch.meta.asOf)).slice(0,12):[];
 const total=book?.batches.reduce((n,b)=>n+b.rows.length,0)??0;
 function rowView(c:RmsCandidate){const {batch:b,line:r}=c;return <div className={s.costTile} style={{overflowWrap:"anywhere"}}><strong>{r.code} · {r.description}</strong><strong>{amount(r.priceMicros,b.meta.currency)} / {r.unit} · {b.meta.basis==="net"?"netto":"brutto"}</strong><small>{typedLabels[r.type]} · {b.meta.source} / {b.meta.edition} · {quarter(b.meta.asOf)} ({b.meta.asOf}) · {b.meta.region}</small><small>{b.name} · {b.sheet??"CSV"} · wiersz {r.row} · SHA-256: {b.sha256}</small></div>;}
 return <details className={s.editor} onToggle={e=>{if(!e.currentTarget.open)lock();}}><summary><strong>Licencjonowane cenniki RMS · prywatny rejestr lokalny</strong>{book?" · "+total+" pozycji":""}</summary>
 <p className={base.muted}>Import własnego legalnego eksportu R/M/S. Nie kupujemy licencji, nie pobieramy danych dostawców i nie przesyłamy cennika do serwera. Dostęp wyłącznie w tej przeglądarce pod hasłem, w zakresie Twojego konta i firmy. Brak automatycznej zmiany ceny, wyceny lub stawki 30 zł/r-g. Cena katalogowa nie jest ofertą ani potwierdzonym zakupem.</p>
 {!book?<form className={s.grid} onSubmit={unlock}><label className={base.field}>Hasło rejestru (12–200 znaków)<input type="password" autoComplete="new-password" value={pass} minLength={12} maxLength={200} required disabled={busy} onChange={e=>setPass(e.target.value)}/></label><button type="submit" className={base.primary} disabled={busy||pass.length<12}>Odblokuj / utwórz lokalny rejestr</button><small>Hasło nie jest wysyłane ani odzyskiwane. Zamykanie panelu blokuje rejestr.</small></form>:<>
 <div className={base.actions}><strong>{book.batches.length}/12 plików · {total}/6000 pozycji</strong><button type="button" className={base.button} disabled={busy} onClick={lock}>Zablokuj</button></div>
 {!book.batches.length&&<p>Brak zapisanych cenników. Nie zaimportowano żadnych danych licencjonowanych.</p>}
 <details><summary>Dodaj dane z własnego eksportu</summary>
 <p className={base.muted}>CSV UTF-8, separator średnik, lub XLSX z jednym jawnym arkuszem wartości, dokładnie kolumny A:E, maks. 2 MiB i 2000 pozycji. Nagłówek: <code>{RMS_HEADER.join(";")}</code>. Kod tekstowy; bez grupowania cyfr i formuł. R: r-g/h, M: jednostka zakupu, S: m-g/h.</p>
 <form onSubmit={prepare} className={s.grid} onChange={()=>{setDraft(null);setReview(false);}}>
 <label className={base.field}>Plik CSV/XLSX<input type="file" accept=".csv,.xlsx" disabled={busy} onChange={e=>{setFile(e.currentTarget.files?.[0]??null);e.currentTarget.value="";}}/><small>{file?.name??"Nie wybrano pliku"}</small></label>
 <label className={base.field}>Separator dziesiętny tekstowej ceny<select value={decimal} disabled={busy} onChange={e=>setDecimal(e.target.value as "comma"|"dot")}><option value="comma">Przecinek, np. 12,3400</option><option value="dot">Kropka, np. 12.3400</option></select></label>
 {([["source","Źródło / dostawca",150],["edition","Identyfikator wydania",100],["region","Region cennika",100],["licenseRef","Opis lub numer podstawy licencji (nie klucz aktywacyjny)",250]] as const).map(([name,label,max])=><label className={base.field} key={name}>{label}<input name={name} required maxLength={max} disabled={busy}/></label>)}
 <label className={base.field}>Data cen (określa kwartał)<input type="date" name="asOf" required disabled={busy}/></label>
 <label className={base.field}>Licencja ważna do (jeśli określona; brak daty = potwierdzam aktualne uprawnienie bez wskazanego terminu)<input type="date" name="validUntil" disabled={busy}/></label>
 <label className={base.field}>Waluta<select name="currency" defaultValue="" required disabled={busy}><option value="">Wybierz</option><option>PLN</option><option>EUR</option><option>USD</option></select></label>
 <label className={base.field}>Podstawa ceny<select name="basis" defaultValue="" required disabled={busy}><option value="">Wybierz</option><option value="net">Netto</option><option value="gross">Brutto</option></select></label>
 <label className={s.confirmCosts}><input name="attested" type="checkbox" required disabled={busy}/> Potwierdzam, że moja licencja zezwala na lokalne przetwarzanie i przechowywanie tych cen oraz porównanie dla własnych potrzeb. Nie wpisuję danych poufnych osób ani klucza licencji.</label>
 <button type="submit" className={base.primary} disabled={busy||!file}>Sprawdź plik lokalnie</button>
 </form></details>
 {draft&&<section className={s.scopeCheck}><h3>Podgląd importu · {draft.rows.length} pozycji</h3><p>{draft.meta.source} · {draft.meta.edition} · {quarter(draft.meta.asOf)} · {draft.meta.region} · {draft.meta.currency} · {draft.meta.basis==="net"?"netto":"brutto"}</p><small style={{overflowWrap:"anywhere"}}>SHA-256: {draft.sha256}; {draft.name}; {draft.sheet??"CSV"}. Uprawnienie zadeklarowane przez użytkownika, nie zweryfikowane u dostawcy.</small>
 {draft.rows.slice(0,5).map(line=><div key={line.row}>{rowView({batch:draft,line})}</div>)}{draft.rows.length>5&&<p>Podgląd pierwszych 5; wszystkie {draft.rows.length} przeszły walidację.</p>}
 <label className={s.confirmCosts}><input type="checkbox" checked={review} disabled={busy} onChange={e=>setReview(e.target.checked)}/> Potwierdzam poprawność źródła, regionu, podstawy cen, kodów, jednostek i uprawnienie do lokalnego zapisu.</label><button type="button" className={base.primary} disabled={!review||busy} onClick={()=>void save()}>Zapisz zaszyfrowany katalog</button><button type="button" className={base.button} disabled={busy} onClick={()=>{setDraft(null);setReview(false);}}>Odrzuć podgląd</button></section>}
 {book.batches.map(b=><div className={s.costTile} key={b.sha256} style={{overflowWrap:"anywhere"}}><strong>{b.meta.source} · {b.meta.edition} · {b.rows.length} pozycji</strong><small>{quarter(b.meta.asOf)} · {b.meta.region} · {b.meta.basis==="net"?"netto":"brutto"} · {b.meta.currency} · {licenseCurrent(b.meta)?"Uprawnienie zadeklarowane":"Termin uprawnienia minął — wyłączono porównania"}</small><small>Podstawa: {b.meta.licenseRef}; {b.meta.validUntil??"brak wskazanej daty końca"}.</small><button type="button" className={base.button} disabled={busy} onClick={()=>void remove(b)}>Usuń lokalną kopię wydania</button></div>)}
 {!!book.batches.length&&<section className={s.scopeCheck}><h3>Wyszukiwanie i porównanie wydań</h3><div className={s.grid}><label className={base.field}>Rodzaj<select value={type} onChange={e=>{setType(e.target.value as RmsType);setSelected("");}}>{RMS_TYPES.map(t=><option key={t} value={t}>{typedLabels[t]}</option>)}</select></label><label className={base.field}>Dokładna jednostka<select value={unit} onChange={e=>{setUnit(e.target.value);setSelected("");}}>{RMS_UNITS.map(u=><option key={u}>{u}</option>)}</select></label><label className={base.field}>Kod lub fragment opisu (min. 2 znaki)<input value={query} maxLength={150} onChange={e=>{setQuery(e.target.value);setSelected("");}}/></label></div>
 <p className={base.muted}>Kandydaci (maks. 40) nie dowodzą zgodności technicznej. Wybierz kod i sprawdź opis oraz jednostkę, zakres i warunki dostawy. Historia porównuje tylko ten sam kod, pełny opis, rodzaj, jednostkę, źródło, region, walutę i podstawę. Nie przeliczamy VAT ani walut.</p>
 {candidates.map(c=><div key={candidateId(c)}>{rowView(c)}<button type="button" className={base.button} onClick={()=>setSelected(candidateId(c))}>Porównaj wcześniejsze wydania tego kodu</button></div>)}
 {query.trim().length>=2&&!candidates.length&&<p>Brak kandydatów dla tej jednostki i rodzaju. Nie uzupełniamy ceny automatycznie.</p>}
 {chosen&&<div className={s.scopeCheck}><h4>Wybrane wydanie i porównywalne wcześniejsze ceny</h4>{rowView(chosen)}{prior.length?prior.map(c=><div key={candidateId(c)}>{rowView(c)}<p>Zmiana względem starszego wydania: {amount(chosen.line.priceMicros-c.line.priceMicros,chosen.batch.meta.currency)} / {c.line.unit}</p></div>):<p>Brak wcześniejszej dokładnie porównywalnej ceny.</p>}<small>Wyłącznie informacja pomocnicza; pozostaje odrębna od historii własnych wycen i rynku.</small></div>}
 </section>}
 </>}
 {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </details>;
}
