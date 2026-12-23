"use client";
import {useState} from "react";
import styles from "./TenderLoop.module.css";
import type {AgendaRow} from "./tender-agenda-view";
import {buildAgendaIcs} from "./tender-agenda-ics";

export default function TenderAgendaExport({rows,page,total,asOf}:{rows:AgendaRow[];page:number;total:number;asOf:string}){
 const result=buildAgendaIcs(rows,new Date(asOf));
 const [status,setStatus]=useState("");
 const download=()=>{
  let url:string|null=null;let link:HTMLAnchorElement|null=null;
  try{
   url=URL.createObjectURL(new Blob([result.text],{type:"text/calendar;charset=utf-8"}));
   link=document.createElement("a");link.href=url;link.download=`TenderLoop-terminy-strona-${page}.ics`;document.body.appendChild(link);link.click();
   setStatus("Wyeksportowano plik ICS bieżącej strony.");
  }catch{setStatus("Nie udało się pobrać pliku ICS. Spróbuj ponownie.");}
  finally{link?.remove();if(url){const objectUrl=url;window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1500);}}
 };
 return <div className={styles.toolbar}>
  <div><button type="button" className={styles.button} disabled={!result.count} onClick={download}>Pobierz ICS · {result.count} terminów</button>
   <small className={styles.muted}> Strona {page}: {result.count} z {total} terminów. Tylko ta strona · import do Google/Outlook, bez automatycznej synchronizacji.</small>
   {result.skipped>0&&<small className={styles.notice}> Pominięto {result.skipped} powtórzonych, sprzecznych lub nieprawidłowych terminów.</small>}
   {status&&<small role="status" className={styles.muted}> {status}</small>}
  </div>
 </div>;
}
