"use client";
import {useCallback,useEffect,useRef,useState} from "react";

/** Hover content remains available while reading/scrolling, and until Escape,
 * explicit dismissal or leaving both the trigger and the portal. The brief
 * delay only bridges the visual gap, never reopens a dismissed preview. */
export function usePreviewInteraction({pinned,onDismiss,enabled=true}:{pinned:boolean;onDismiss:()=>void;enabled?:boolean}){
 const trigger=useRef<HTMLElement|SVGElement|null>(null),panel=useRef<HTMLElement|null>(null);
 const [hovered,setHovered]=useState(false);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null),pointer=useRef(false),suppress=useRef(false);
 const cancel=useCallback(()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}},[]);
 const clear=useCallback(()=>{cancel();pointer.current=false;setHovered(false);},[cancel]);
 const schedule=useCallback(()=>{cancel();timer.current=setTimeout(()=>{timer.current=null;const active=document.activeElement;if(pointer.current||trigger.current?.contains(active)||panel.current?.contains(active))return;setHovered(false);},280);},[cancel]);
 const focus=useCallback(()=>{cancel();if(!suppress.current&&enabled)setHovered(true);},[cancel,enabled]);
 const enter=useCallback((e:{pointerType:string})=>{if(e.pointerType!=="mouse")return;pointer.current=true;cancel();if(enabled)setHovered(true);},[cancel,enabled]);
 const leave=useCallback((e:{relatedTarget:EventTarget|null})=>{if(e.relatedTarget instanceof Node&&(trigger.current?.contains(e.relatedTarget)||panel.current?.contains(e.relatedTarget)))return;pointer.current=false;schedule();},[schedule]);
 const blur=useCallback((e:{relatedTarget:EventTarget|null})=>{if(e.relatedTarget instanceof Node&&(trigger.current?.contains(e.relatedTarget)||panel.current?.contains(e.relatedTarget)))return;suppress.current=false;schedule();},[schedule]);
 const dismiss=useCallback((restoreFocus:boolean)=>{
  if(restoreFocus&&panel.current?.contains(document.activeElement)){suppress.current=true;trigger.current?.focus({preventScroll:true});suppress.current=false;}
  clear();onDismiss();
 },[clear,onDismiss]);
 const open=enabled&&(pinned||hovered);
 useEffect(()=>{if(!open)return;function escape(e:KeyboardEvent){if(e.key==="Escape"){e.preventDefault();dismiss(true);}}
  document.addEventListener("keydown",escape);return()=>document.removeEventListener("keydown",escape);
 },[open,dismiss]);
 useEffect(()=>cancel,[cancel]);
 const setTrigger=useCallback((node:HTMLElement|SVGElement|null)=>{trigger.current=node;},[]);
 const setPanel=useCallback((node:HTMLElement|null)=>{panel.current=node;},[]);
 const focusPanel=useCallback(()=>requestAnimationFrame(()=>panel.current?.focus({preventScroll:true})),[]);
 return {setTrigger,setPanel,focusPanel,open,enter,leave,focus,blur,dismiss,clear};
}
