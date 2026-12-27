"use client";
import {useCallback,useEffect,useId,useRef,useState,type Dispatch,type SetStateAction} from "react";
import {createPortal} from "react-dom";
import {storedDocumentPreview} from "../../lib/tenders/document-preview";
import {usePreviewInteraction} from "./usePreviewInteraction";
import styles from "./TenderLoop.module.css";
import s from "./TenderDocumentPreview.module.css";
type Doc={id:string;title:string;version?:number|string|null;created_at?:string|null;content_excerpt?:string|null};
type Props={doc:Doc;historical?:boolean;active:string|null;onActive:Dispatch<SetStateAction<string|null>>};
export default function TenderDocumentPreview({doc,historical=false,active,onActive}:Props){
 const preview=storedDocumentPreview(doc.content_excerpt);
 const id=useId(),target=useRef<HTMLButtonElement|null>(null),full=useRef<HTMLDetailsElement>(null),[expanded,setExpanded]=useState(false),[pos,setPos]=useState<{left:number;top?:number;bottom?:number;width:number;maxHeight:number}|null>(null);
 const pinned=active===id,enabled=!!preview&&!expanded&&(active===null||pinned);
 const close=useCallback(()=>onActive(old=>old===id?null:old),[onActive,id]);
 useEffect(()=>()=>close(),[close]);
 const {open,setPanel,setTrigger,focusPanel,enter,leave,focus,blur,dismiss}=usePreviewInteraction({pinned,onDismiss:close,enabled});
 const bind=useCallback((node:HTMLButtonElement|null)=>{target.current=node;setTrigger(node);},[setTrigger]);
 useEffect(()=>{if(!open)return;
  function place(){const a=target.current?.getBoundingClientRect();if(!a)return;const width=Math.min(440,window.innerWidth-16),above=a.top-12,below=window.innerHeight-a.bottom-12;
   setPos({left:Math.max(8,Math.min(a.left,window.innerWidth-width-8)),...(below>=220||below>=above?{top:a.bottom+5,maxHeight:Math.max(64,below)}:{bottom:window.innerHeight-a.top+5,maxHeight:Math.max(64,above)}),width});}
  place();window.addEventListener("resize",place);window.addEventListener("scroll",place,true);
  return()=>{window.removeEventListener("resize",place);window.removeEventListener("scroll",place,true);};
 },[open]);
 const expand=()=>{dismiss(false);if(full.current){full.current.open=true;setExpanded(true);requestAnimationFrame(()=>full.current?.querySelector("summary")?.focus({preventScroll:true}));}};
 if(!preview)return <small className={styles.muted}>Brak zapisanego wyciągu. Sprawdź dokument źródłowy, jeśli jest dostępny.</small>;
 const validDate=doc.created_at&&Number.isFinite(Date.parse(doc.created_at))?new Date(doc.created_at).toLocaleDateString("pl-PL",{timeZone:"Europe/Warsaw"}):null;
 return <div className={s.root}>
  <button ref={bind} type="button" className={styles.button+" "+s.trigger} aria-label={"Podejrzyj zapisany wyciąg: "+doc.title} aria-expanded={open||expanded} aria-controls={expanded?id+"-full":open?id:undefined} onPointerEnter={enter} onPointerLeave={leave} onFocus={focus} onBlur={blur} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();if(expanded){full.current?.querySelector("summary")?.focus();return;}if(pinned)dismiss(false);else{onActive(id);focusPanel();}}}} onClick={e=>{if(expanded){full.current?.querySelector("summary")?.focus();return;}if(pinned)dismiss(false);else{onActive(id);if(e.detail===0)focusPanel();}}}>
   {expanded?"Zapisany wyciąg otwarty":"Podgląd wyciągu"} <small>{preview.length.toLocaleString("pl-PL")} zn.</small>
  </button>
  {open&&pos&&createPortal(<section id={id} ref={setPanel} tabIndex={0} role="region" aria-label="Podgląd zapisanego wyciągu dokumentu" className={s.popover} style={pos} onPointerEnter={enter} onPointerLeave={leave} onFocus={focus} onBlur={blur}>
   <header><strong>{doc.title}</strong><button type="button" className={styles.button} aria-label="Zamknij podgląd dokumentu" onClick={()=>dismiss(true)}>×</button></header>
   <small>{historical?"Historia · ":""}{doc.version!=null?"Wersja "+doc.version:"Wersja nieustalona"}{validDate?" · "+validDate:""}</small>
   <p className={s.text}>{preview.text}{preview.truncated&&<span aria-label="Dalszy tekst w wyciągu">…</span>}</p>
   <small>{preview.truncated?"Pierwsze "+preview.text.length+" z "+preview.length+" znaków. ":""}Zapisany wyciąg, nie pełny dokument. Bez ponownego odczytu źródła.</small>
   <div><button type="button" className={styles.button} onClick={expand}>Pokaż cały zapisany wyciąg</button></div>
  </section>,document.body)}
  <details ref={full} id={id+"-full"} data-document-excerpt hidden={!expanded} onToggle={e=>{const next=e.currentTarget.open;setExpanded(next);if(next)close();else if(expanded)requestAnimationFrame(()=>target.current?.focus({preventScroll:true}));}}>
   <summary>Cały zapisany wyciąg · {preview.length.toLocaleString("pl-PL")} znaków</summary>{expanded&&<p className={s.text}>{doc.content_excerpt}</p>}
  </details>
 </div>;
}
