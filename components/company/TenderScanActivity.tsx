"use client";
import {useEffect,useState} from "react";
import {readScanActivity,SCAN_ACTIVE_POLL_MS,SCAN_IDLE_POLL_MS,type ScanActivity} from "@/lib/tenders/scan-activity";
import TenderActivityMark from "./TenderActivityMark";
const formatted=(iso:string)=>new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"short",timeStyle:"short"}).format(new Date(iso));
const statusLabels={ok:"zakończony",partial:"częściowy",error:"błąd",skipped:"pominięty",cancelled:"przerwany"};
export function useTenderScanActivity(workspaceId:string,enabled:boolean,refresh:number,localRunning:boolean){
 const [read,setRead]=useState<{workspaceId:string;activity:ScanActivity|null;failed:boolean}|null>(null);
 useEffect(()=>{
  if(!enabled)return;
  let alive=true,timer:ReturnType<typeof setTimeout>|undefined,controller:AbortController|undefined;
  const clear=()=>{clearTimeout(timer);controller?.abort();controller=undefined;};
  const visible=()=>document.visibilityState!=="hidden";
  const poll=async()=>{
   if(!alive||!visible()||controller)return;
   const ctrl=new AbortController();controller=ctrl;let active=false;
   const deadline=setTimeout(()=>ctrl.abort(),12_000);
   try{
    const response=await fetch("/api/company/tenders/scan-activity?workspaceId="+encodeURIComponent(workspaceId),{cache:"no-store",signal:ctrl.signal});
    const body=await response.json(),activity=response.ok?readScanActivity(body.activity):null;
    if(!activity)throw Error("Stan skanu niepotwierdzony");
    if(alive&&controller===ctrl&&!ctrl.signal.aborted){active=activity.state==="running";setRead({workspaceId,activity,failed:false});}
   }catch{if(alive&&controller===ctrl&&visible())setRead(previous=>({workspaceId,activity:previous?.workspaceId===workspaceId?previous.activity:null,failed:true}));}
   finally{clearTimeout(deadline);if(controller===ctrl){controller=undefined;if(alive&&visible())timer=setTimeout(poll,active?SCAN_ACTIVE_POLL_MS:SCAN_IDLE_POLL_MS);}}
  };
  const visibility=()=>{clear();if(visible())void poll();else setRead(previous=>previous?.workspaceId===workspaceId?{...previous,failed:true}:previous);};
  void poll();document.addEventListener("visibilitychange",visibility);
  return()=>{alive=false;clear();document.removeEventListener("visibilitychange",visibility);};
 },[workspaceId,enabled,refresh,localRunning]);
 return read?.workspaceId===workspaceId?read:null;
}
export default function TenderScanActivity({read,localRunning=false}:{read:ReturnType<typeof useTenderScanActivity>;localRunning?:boolean}){
 if(localRunning)return <TenderActivityMark label="Skanowanie źródeł w toku" detail="Żądanie bieżącego skanu. Liczba pozostałych prac nie jest jeszcze znana."/>;
 if(!read)return null;
 const last=read.activity?.last,previous=last?("Ostatni potwierdzony skan "+last.mode+": "+statusLabels[last.status]+", "+formatted(last.at)+"."):"Brak potwierdzonego zakończenia skanu.";
 if(read.failed)return <TenderActivityMark state="unavailable" label="Aktualny stan skanera niedostępny" detail={previous}/>;
 const a=read.activity;if(!a)return null;
 if(a.state==="running")return <TenderActivityMark label={`Skan ${a.mode} zgłoszony`} detail={`Rozpoczęcie ${formatted(a.startedAt!)}; nie znamy etapów ani pozostałej liczby. ${previous}`}/>;
 if(a.state==="unconfirmed")return <TenderActivityMark state="unconfirmed" label="Nie potwierdzono aktualnej aktywności skanera" detail={`Ostatnie zgłoszenie ${formatted(a.startedAt!)}. ${previous}`}/>;
 if(last?.status==="partial"||last?.status==="error")return <TenderActivityMark state="partial" label={`Ostatni skan: ${statusLabels[last.status]}`} detail={previous}/>;
 return null;
}
