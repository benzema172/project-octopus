"use client";
import {useState,type FormEvent} from "react";
import styles from "./TenderLoop.module.css";

type Fields={url:string;title:string;buyer:string;reference:string;place:string;deadline:string;evidence:string;confirmSource:boolean};
type Review={digest:string;source:{id:string;url:string};title:string;buyer:string;reference:string;deadline:string;obtainedOn:string;attribution:string;location:{name:string;distance:number;accuracy:number};scope:{radius_km:number};industries:string[];evidence:string};
const start:Fields={url:"",title:"",buyer:"",reference:"",place:"",deadline:"",evidence:"",confirmSource:false};
export default function TenderBkManual({workspaceId,onSelect,onSaved}:{workspaceId:string;onSelect:(id:string)=>void;onSaved:()=>void}){
 const [fields,setFields]=useState(start),[review,setReview]=useState<Review|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[existing,setExisting]=useState<string|null>(null);
 function change<K extends keyof Fields>(key:K,value:Fields[K]){setFields(p=>({...p,[key]:value,...(key!=="confirmSource"?{confirmSource:false}:{})}));setReview(null);setError("");setExisting(null);}
 async function send(save:boolean){if(busy||save&&!review)return;setBusy(true);setError("");setExisting(null);
  try{const response=await fetch("/api/company/tenders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,action:save?"importBkNotice":"reviewBkNotice",notice:fields,...(save&&{digest:review!.digest})})});const result=await response.json();
   if(!response.ok){setReview(null);if(typeof result.existingId==="string")setExisting(result.existingId);throw Error(result.error??"Nie udało się sprawdzić rekordu BK.");}
   if(save){if(typeof result.tender?.id!=="string")throw Error("Brak potwierdzenia zapisu.");setFields(start);setReview(null);onSaved();onSelect(result.tender.id);}
   else{if(typeof result.review?.digest!=="string")throw Error("Nieprawidłowy podgląd.");setReview(result.review);}
  }catch(e){setError(e instanceof Error?e.message:"Błąd odczytu.");}finally{setBusy(false);}
 }
 function submit(e:FormEvent){e.preventDefault();void send(false);}
 return <details className={styles.panel}><summary><strong>Baza Konkurencyjności: dodaj wybrane ogłoszenie</strong></summary>
 <p className={styles.notice}>Import ręczny z publicznej karty BK2021. Nie ma automatycznego skanu ani pobierania danych z nieudokumentowanego API. Rekord nie jest automatycznie aktualizowany przez BK.</p>
 <p><a href="https://bazakonkurencyjnosci.funduszeeuropejskie.gov.pl/" target="_blank" rel="noreferrer">Otwórz oficjalną Bazę Konkurencyjności ↗</a></p>
 <form onSubmit={submit} className={styles.stack}>
 <fieldset disabled={busy} className={styles.stack} style={{border:0,padding:0,margin:0,minWidth:0}}>
 <label className={styles.field}>Bezpośredni adres ogłoszenia<input type="url" required maxLength={240} value={fields.url} onChange={e=>change("url",e.target.value)} placeholder="https://bazakonkurencyjnosci.funduszeeuropejskie.gov.pl/ogloszenia/…"/></label>
 <label className={styles.field}>Nazwa zadania<input required maxLength={350} value={fields.title} onChange={e=>change("title",e.target.value)}/></label>
 <label className={styles.field}>Zamawiający<input required maxLength={250} value={fields.buyer} onChange={e=>change("buyer",e.target.value)}/></label>
 <label className={styles.field}>Numer ogłoszenia / postępowania<input required maxLength={250} value={fields.reference} onChange={e=>change("reference",e.target.value)}/></label>
 <label className={styles.field}>Jedno rzeczywiste miejsce robót (nie siedziba)<input required maxLength={150} value={fields.place} onChange={e=>change("place",e.target.value)} placeholder="Łekno, powiat wągrowiecki"/></label>
 <label className={styles.field}>Termin ofert (czas polski)<input type="datetime-local" required value={fields.deadline} onChange={e=>change("deadline",e.target.value)}/></label>
 <label className={styles.field}>Dowód z karty: miejsce i termin (jedna linia)<input required maxLength={900} value={fields.evidence} onChange={e=>change("evidence",e.target.value)}/></label>
 <label className={styles.check}><input type="checkbox" required checked={fields.confirmSource} onChange={e=>change("confirmSource",e.target.checked)}/>Sprawdziłem aktualną opublikowaną kartę, jej termin i kompletne pojedyncze miejsce robót.</label>
 <button className={styles.button} disabled={busy||!fields.confirmSource}>Sprawdź zakres i duplikaty</button>
 </fieldset></form>
 {error&&<p role="alert">{error}</p>}{existing&&<button type="button" className={styles.button} onClick={()=>onSelect(existing)}>Otwórz istniejącą kartę</button>}
 {review&&<section className={styles.listItem}><h3>Podgląd przed zapisem</h3><b>{review.title}</b><p>{review.buyer} · {review.reference}</p><p>{review.location.name}: {review.location.distance} km (±{review.location.accuracy} km) / {review.scope.radius_km} km</p><p>Oferty: {new Date(review.deadline).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw"})}</p><p style={{overflowWrap:"anywhere"}}>{review.evidence}</p><small>{review.attribution} · pozyskano {review.obtainedOn}; dane przepisane i przetworzone ręcznie.</small><p className={styles.muted}>Zapis tworzy nową sprawę do decyzji, bez potwierdzania pełności ani udziału. Nie pobiera załączników.</p><button type="button" className={styles.primary} disabled={busy} onClick={()=>void send(true)}>Zapisz do rejestru</button></section>}
 </details>;
}
