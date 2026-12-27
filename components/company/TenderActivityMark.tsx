"use client";
import {useId,useState} from "react";
import {CircleAlert,Clock3} from "lucide-react";
import s from "./TenderActivityMark.module.css";
export type ActivityState="running"|"idle"|"partial"|"unconfirmed"|"unavailable";
/** A marker belongs beside the exact operation, never represents simulated progress. */
export default function TenderActivityMark({state="running",label,detail,remaining}:{state?:ActivityState;label:string;detail?:string;remaining?:number}){
 const [open,setOpen]=useState(false),id=useId();
 const count=Number.isSafeInteger(remaining)&&remaining!==undefined&&remaining>=0?remaining:undefined;
 const text=label+(count!==undefined?" · Pozostało w partii: "+count:"")+(detail?" · "+detail:"");
 return <span className={s.mark} data-state={state} data-open={open} data-tender-activity="true" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}>
  <span className={s.srOnly} role="status" aria-live="polite">{label}{count!==undefined?" · Pozostało w partii: "+count:""}</span>
  <button type="button" aria-label={label+(count!==undefined?", pozostało w partii: "+count:"")} aria-describedby={id} aria-expanded={open} onClick={()=>setOpen(v=>!v)} onKeyDown={e=>{if(e.key==="Escape"){setOpen(false);e.currentTarget.blur();}}}>
   {state==="running"?<span className={s.icon+" "+s.spin} aria-hidden="true"/>:state==="idle"?<Clock3 className={s.icon} aria-hidden="true"/>:<CircleAlert className={s.icon} aria-hidden="true"/>}{count!==undefined&&<span aria-hidden="true">{count}</span>}
  </button><span className={s.tip} id={id} role="tooltip">{text}</span>
 </span>;
}
