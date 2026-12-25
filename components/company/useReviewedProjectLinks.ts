"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {linkRow,type ProjectLinkList,type ProjectLinkSource} from "@/lib/tenders/reviewed-project-links";
import type {DrawingCostRow} from "@/lib/tenders/drawing-estimate-links";
export type ProjectLinkController={list:ProjectLinkList|null;loading:boolean;busy:boolean;error:string;notice:string;canWrite:boolean;refresh:()=>void;review:(row:DrawingCostRow,source:ProjectLinkSource,revision:number)=>void;revoke:(id:string)=>void};
export function useReviewedProjectLinks(workspaceId:string,tenderId:string,documentKey:string,revision:number,enabled:boolean,canWrite:boolean):ProjectLinkController{
 const [reload,setReload]=useState(0),[result,setResult]=useState<{key:string;list:ProjectLinkList|null;error:string}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[actionError,setActionError]=useState("");
 const lock=useRef(false),alive=useRef(true);
 const key=JSON.stringify([workspaceId,tenderId,documentKey,revision,reload]);
 const endpoint="/api/company/tenders/project-links";
 const list=enabled&&result?.key===key?result.list:null;
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{
  if(!enabled)return;
  const ctrl=new AbortController();
  fetch(endpoint+"?"+new URLSearchParams({workspaceId,tenderId}),{signal:ctrl.signal,cache:"no-store"}).then(async r=>{
   const b=await r.json();if(!r.ok||!Array.isArray(b.links)||typeof b.revision!=="number")throw Error(b.error??"Nie udało się odczytać mapy.");
   if(!ctrl.signal.aborted)setResult({key,list:b,error:""});
  }).catch(e=>{if(!ctrl.signal.aborted)setResult({key,list:null,error:e instanceof Error?e.message:"Błąd odczytu mapy."});});
  return()=>ctrl.abort();
 },[key,enabled,workspaceId,tenderId]);
 const refresh=useCallback(()=>{setActionError("");setNotice("");setReload(v=>v+1);},[]);
 const mutate=async(action:"review"|"revoke",payload:Record<string,unknown>)=>{
  if(lock.current||!canWrite)return;lock.current=true;setBusy(true);setActionError("");setNotice("");
  try{
   const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workspaceId,tenderId,action,...payload})});
   const b=await r.json();if(!r.ok||b.saved!==true)throw Error(b.error??"Zapis niepotwierdzony.");
   if(alive.current)setNotice(action==="review"?(b.duplicate?"To powiązanie już zapisano.":"Powiązanie zapisano; odświeżam stan mapy."):"Cofnięto powiązanie; historia zachowana.");
  }catch(e){if(alive.current)setActionError(e instanceof Error?e.message:"Nie potwierdzono operacji.");}
  finally{lock.current=false;if(alive.current){setBusy(false);setReload(v=>v+1);}}
 };
 function review(row:DrawingCostRow,source:ProjectLinkSource,rev:number){
  if(!list?.writable||list.documentKey!==documentKey||list.revision!==rev||!canWrite||busy)return;
  const name=source.kind!=="stored_excerpt"?source.name+" · strona "+source.page+" · "+source.label.text:source.title+" · "+source.quote;
  if(window.confirm("Potwierdź powiązanie projektu z pozycją: "+row.label+"\n\n"+name+"\n\nZapiszesz metadane i tekst w przestrzeni firmowej. Bez przesłania PDF, zmiany ilości lub ceny. Czy sprawdzono zakres i źródło?")){
   void mutate("review",{proposal:{revision:rev,documentKey,row:linkRow(row),source,confirmed:true}});
  }
 }
 function revoke(id:string){
  if(!list||list.partial||list.invalid||!canWrite||busy)return;
  if(window.confirm("Cofnąć zatwierdzone powiązanie? Historia pozostanie w rejestrze, kosztorys bez zmian."))void mutate("revoke",{targetId:id,confirmed:true});
 }
 return {list,loading:enabled&&result?.key!==key,busy,error:actionError||(result?.key===key?result.error:""),notice,canWrite,refresh,review,revoke};
}
