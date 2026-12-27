"use client";
import {useCallback,useSyncExternalStore} from "react";
import {createPortal} from "react-dom";
import base from "./TenderLoop.module.css";
import s from "./TenderContextFeedback.module.css";
export type FeedbackMeta={context:string;anchor?:HTMLElement|null;tone?:"review"};
function activeAnchor(anchor:HTMLElement|null|undefined){return !!anchor&&anchor.isConnected&&!anchor.closest("details:not([open]),[hidden],[aria-hidden=true]");}
export function tenderFeedbackAnchor(target:EventTarget|null,actionsClass?:string):HTMLElement|null{
 if(!(target instanceof Element)||!target.closest("main[data-detail]"))return null;
 const selector="form[data-tender-draft=true],[data-tender-feedback-anchor=true]"+(actionsClass?",."+actionsClass:"");
 const anchor=target.closest(selector);
 return anchor instanceof HTMLElement&&activeAnchor(anchor)?anchor:null;
}
export default function TenderContextFeedback({message,tone,meta,onDismiss,onRefresh}:{message:string;tone:"success"|"error"|"review";meta?:FeedbackMeta|null;onDismiss?:()=>void;onRefresh?:()=>void}){
 const anchor=meta?.anchor??null;
 // Monitor connection/closed disclosure only while this particular feedback is
 // shown. If the triggering control disappears, the same message falls back.
 const subscribe=useCallback((listener:()=>void)=>{
  if(!anchor)return ()=>{};
  const root=anchor.closest("main[data-detail]")??document.body;
  const observer=new MutationObserver(listener);observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden","open","aria-hidden"]});
  return()=>observer.disconnect();
 },[anchor]);
 const snapshot=useCallback(()=>activeAnchor(anchor),[anchor]);
 const anchored=useSyncExternalStore(subscribe,snapshot,()=>false);
 if(!message)return null;
 const content=<div className={s.feedback} data-tone={tone} data-anchored={anchored} role={tone==="error"?"alert":"status"}><span className={s.mark} aria-hidden="true">{tone==="success"?"✓":"!"}</span><div className={s.text}>{meta?.context&&<small>{meta.context}</small>}<span>{message}</span></div><div className={s.actions}>{onRefresh&&<button type="button" className={base.button} onClick={onRefresh}>Odśwież dane</button>}{onDismiss&&<button type="button" className={base.button+" "+s.close} aria-label="Zamknij komunikat" title="Zamknij komunikat" onClick={onDismiss}>×</button>}</div></div>;
 return anchored&&anchor?createPortal(content,anchor):content;
}
