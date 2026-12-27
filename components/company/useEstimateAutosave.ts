"use client";
import {useEffect,useLayoutEffect,useRef,useState,useCallback} from "react";
import type {EstimateInput} from "@/lib/tenders/estimates";
import {draftScope,estimateDraftHash,readDraft,writeDraft,changeDraft,decodeDraft,validateEstimateDraft,matchesDraft,DraftConflict,type LocalEstimateDraft,type DraftEnvelope} from "@/lib/tenders/estimate-autosave";

type Candidate={record:DraftEnvelope;raw:string|null;payload:LocalEstimateDraft|null;matching:boolean};
type State={phase:"idle"|"pending"|"saved"|"candidate"|"error";candidate?:Candidate;at?:number;message?:string};
type Session={scope:string;saved:EstimateInput;hash:string;revision:number;token:string|null;ready:boolean;closed:boolean;discarded:boolean;blocked:boolean;timer:ReturnType<typeof setTimeout>|null;tail:Promise<void>;last:LocalEstimateDraft|null;current:LocalEstimateDraft|null;dirty:boolean;candidate?:Candidate};
const idle:State={phase:"idle"};
function stop(s:Session){if(s.timer!==null)clearTimeout(s.timer);s.timer=null;}
export function useEstimateAutosave({workspaceId,userId,tenderId,enabled,saved,payload,dirty}:{workspaceId:string;userId:string;tenderId:string;enabled:boolean;saved:EstimateInput|null;payload:LocalEstimateDraft|null;dirty:boolean}){
  const current=useRef<Session|null>(null);
  const previous=useRef<Promise<void>>(Promise.resolve());
  const latest=useRef({payload,dirty});
  const [view,setView]=useState<{saved:EstimateInput;scope:string;state:State}|null>(null);
  const publish=useCallback((session:Session,state:State)=>{if(current.current===session&&!session.closed)setView(old=>old?.saved===session.saved&&old.scope===session.scope&&old.state.phase===state.phase&&old.state.message===state.message&&old.state.at===state.at&&old.state.candidate===state.candidate?old:{saved:session.saved,scope:session.scope,state});},[]);
  const enqueue=useCallback((s:Session,job:()=>Promise<void>)=>{
    s.tail=s.tail.then(job).catch(e=>{s.blocked=true;publish(s,{phase:"error",message:e instanceof DraftConflict?e.message:"Zapis lokalny niedostępny. Zapisz kosztorys lub pobierz CSV."});});
    previous.current=s.tail;
    return s.tail;
  },[publish]);
  const flush=useCallback((s:Session)=>{
    stop(s);
    if(!s.ready||s.closed||s.blocked||s.discarded)return;
    const value=s.current,hasChanges=s.dirty;
    if(hasChanges&&!value)return;
    if(hasChanges&&s.last===value)return;
    s.last=hasChanges?value:null;
    if(hasChanges)publish(s,{phase:"pending"});
    void enqueue(s,async()=>{
      if(s.blocked||s.discarded)return;
      if(hasChanges&&value){
        const record=await writeDraft(s.scope,s.hash,s.revision,s.token,value);
        s.token=record.token;
        if(!s.timer&&s.last===value)publish(s,{phase:"saved",at:record.updatedAt});
      }else if(s.token!==null){
        await changeDraft(s.scope,s.token,null);s.token=null;
        if(!s.dirty)publish(s,idle);
      }else if(!s.dirty)publish(s,idle);
    });
  },[enqueue,publish]);
  const schedule=useCallback((s:Session)=>{
    if(!s.ready||s.closed||s.blocked||s.discarded)return;
    if(s.dirty){stop(s);publish(s,{phase:"pending"});s.timer=setTimeout(()=>flush(s),650);}
    else if(s.timer||s.token||s.last){stop(s);flush(s);}
  },[flush,publish]);
  useLayoutEffect(()=>{latest.current={payload,dirty};const s=current.current;if(s){s.current=payload;s.dirty=dirty;schedule(s);}},[payload,dirty,schedule]);
  useEffect(()=>{
    if(!enabled||!saved)return;
    let key:string;try{key=draftScope(workspaceId,userId,tenderId);}catch{return;}
    const s:Session={scope:key,saved,hash:"",revision:saved.revision??0,token:null,ready:false,closed:false,discarded:false,blocked:false,timer:null,tail:Promise.resolve(),last:null,current:latest.current.payload,dirty:latest.current.dirty};
    const wait=previous.current;current.current=s;
    void (async()=>{
      try{
        await wait;if(s.closed||s.discarded)return;
        s.hash=await estimateDraftHash(saved);
        const record=await readDraft(key);
        if(s.closed||s.discarded)return;
        if(record){
          let raw:string|null=null,restorable:LocalEstimateDraft|null=null;
          try{raw=await decodeDraft(record);const data:unknown=JSON.parse(raw);if(validateEstimateDraft(data,record.revision))restorable=data;}catch{/* retain candidate for explicit discard */}
          if(s.closed||s.discarded)return;
          s.candidate={record,raw,payload:restorable,matching:matchesDraft(record,s.hash,s.revision)};
          publish(s,{phase:"candidate",candidate:s.candidate});
        }else{s.ready=true;publish(s,idle);schedule(s);}
      }catch{if(!s.closed&&!s.discarded){s.blocked=true;publish(s,{phase:"error",message:"Zapis lokalny niedostępny. Możesz nadal zapisać kosztorys."});}}
    })();
    const persist=()=>{if(document.visibilityState==="hidden")flush(s);};
    document.addEventListener("visibilitychange",persist);
    const pagehide=()=>flush(s);window.addEventListener("pagehide",pagehide);
    return()=>{flush(s);s.closed=true;stop(s);document.removeEventListener("visibilitychange",persist);window.removeEventListener("pagehide",pagehide);if(current.current===s)current.current=null;};
  },[enabled,saved,workspaceId,userId,tenderId,publish,schedule,flush]);
  const discardOwned=useCallback(()=>{
    const s=current.current;if(!s||!s.ready||s.discarded)return;
    s.discarded=true;stop(s);
    void enqueue(s,async()=>{if(s.token!==null){await changeDraft(s.scope,s.token,null);s.token=null;}publish(s,idle);});
  },[enqueue,publish]);
  const discardCandidate=useCallback(()=>{
    const s=current.current,c=s?.candidate;if(!s||!c||s.blocked||s.ready)return;
    s.blocked=true;publish(s,{phase:"pending"});
    void enqueue(s,async()=>{
      await changeDraft(s.scope,c.record.token,null);
      s.token=null;s.candidate=undefined;s.blocked=false;s.ready=true;publish(s,idle);schedule(s);
    });
  },[enqueue,publish,schedule]);
  const restore=useCallback(async(apply:(draft:LocalEstimateDraft)=>void)=>{
    const s=current.current,c=s?.candidate;if(!s||!c?.matching||!c.payload||s.dirty||s.blocked||s.ready)return;
    s.blocked=true;publish(s,{phase:"pending"});
    await enqueue(s,async()=>{
      const next=await writeDraft(s.scope,s.hash,s.revision,c.record.token,c.payload!);
      s.token=next.token;
      if(s.closed||current.current!==s)return;
      s.candidate=undefined;s.blocked=false;s.ready=true;s.last=c.payload;apply(c.payload!);publish(s,{phase:"saved",at:next.updatedAt});
    });
  },[enqueue,publish]);
  return {state:enabled&&view?.saved===saved&&view.scope===JSON.stringify([workspaceId,userId,tenderId])?view.state:idle,restore,discardCandidate,discardOwned};
}
