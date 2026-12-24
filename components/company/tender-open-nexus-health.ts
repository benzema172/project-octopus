export type NexusHour={windowStart:string;windowEnd:string;state:string;freshness?:string|null;sourceModifiedAt?:string|null;finishedAt?:string|null;acceptedCount?:number|null;rowCount?:number|null};
const labels:Record<string,string>={ok:"Pobrano",partial:"Częściowy wynik",error:"Błąd odczytu",running:"W toku",abandoned:"Niepotwierdzony odczyt",cancelled:"Anulowano",not_captured:"Nie odczytano"};
export const verifiedNexusRows=(hour:NexusHour)=>hour.freshness==="verified"&&(hour.state==="ok"||hour.state==="partial");
export function nexusCoverageSummary(windows:readonly NexusHour[],hours:number){
 const full=windows.filter(w=>verifiedNexusRows(w)&&w.state==="ok").length;
 const partial=windows.filter(w=>verifiedNexusRows(w)&&w.state==="partial").length;
 const stale=windows.filter(w=>w.freshness==="stale").length;
 return {full,partial,stale,unverified:Math.max(0,hours-full-partial)};
}
export function nexusHourPresentation(hour:NexusHour){
 const accepted=verifiedNexusRows(hour)&&Number.isSafeInteger(hour.acceptedCount)&&Number(hour.acceptedCount)>=0;
 const sourceTime=Date.parse(hour.sourceModifiedAt??""),end=Date.parse(hour.windowEnd);
 const lag=hour.freshness==="stale"&&Number.isFinite(sourceTime)&&Number.isFinite(end)&&sourceTime<end?Math.ceil((end-sourceTime)/60000):null;
 return {
   status:hour.freshness==="stale"?"Nieaktualny plik źródła":(hour.state==="ok"||hour.state==="partial")&&!verifiedNexusRows(hour)?"Niepotwierdzona aktualność":labels[hour.state]??"Stan nieustalony",
   tone:verifiedNexusRows(hour)&&hour.state==="ok"?"ok":hour.state==="error"?"error":hour.state==="not_captured"?"neutral":"warning",
   accepted:accepted?`${hour.acceptedCount} / ${hour.rowCount??"–"}`:"Nie ustalono",lag,
 };
}
