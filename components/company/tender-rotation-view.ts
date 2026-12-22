import {BZP_PROVINCES,REGIONAL_WINDOWS,type BzpProvince,type RegionalWindow} from "../../lib/tenders/bzp-regions";
import {parseRotationSettings,type RotationSettings} from "../../lib/tenders/regional-rotation";

export type RotationDispatch={dispatch_day:string;province:BzpProvince;window_id:RegionalWindow;run_key:string;created_at:string;scan_status:string|null;scan_started:string|null;scan_finished:string|null};
export type RotationForecast={day:string;province:BzpProvince;window:RegionalWindow;runKey:string};
export type RotationCoverage={province:BzpProvince;window_id:RegionalWindow;status:string|null;created_at:string|null;finished_at:string|null;publication_from:unknown;publication_to:unknown;last_ok_finished_at:string|null;last_ok_from:unknown;last_ok_to:unknown};
export type RotationRead={settings:RotationSettings;scannerReady:boolean;effectiveEnabled:boolean;hourWarsaw:number;lastDispatch:RotationDispatch|null;nextPlanned:RotationForecast|null;coverage:RotationCoverage[]};
export function parseRotationRead(raw:unknown):RotationRead{
 if(!raw||typeof raw!=="object")throw new Error("Nie otrzymano ustawień rotacji.");
 const value=raw as Record<string,unknown>,settings=parseRotationSettings(value.settings);
 if(!settings||typeof value.scannerReady!=="boolean"||typeof value.effectiveEnabled!=="boolean"||!Array.isArray(value.coverage)||typeof value.hourWarsaw!=="number")throw new Error("Nieprawidłowa odpowiedź ustawień rotacji.");
 return {...value,settings} as RotationRead;
}
export function rotationValidation(settings:RotationSettings,scannerReady:boolean){
 if(!parseRotationSettings(settings))return "Wybierz maksymalnie 4 województwa, niepowtarzające się przedziały i co najmniej po jednym, jeśli włączasz rotację.";
 if(settings.enabled&&!scannerReady)return "Aby włączyć rotację, włącz skaner i źródło BZP.";
 return null;
}
export function rotationRunLabel(status:string|null|undefined,hasReservation=false){
 if(status==="ok")return {label:"Zakończono pomyślnie",tone:"ok"};
 if(status==="partial")return {label:"Częściowy wynik",tone:"warning"};
 if(status==="error")return {label:"Błąd skanu",tone:"error"};
 if(status==="running")return {label:"Skan w toku",tone:"warning"};
 if(status)return {label:"Niepotwierdzony wynik",tone:"warning"};
 return hasReservation?{label:"Rezerwacja bez potwierdzonego skanu",tone:"warning"}:{label:"Brak zarejestrowanego skanu",tone:"neutral"};
}
export function rotationDate(value:unknown){
 if(typeof value!=="string"||!Number.isFinite(Date.parse(value)))return "Nie zapisano";
 if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value.split("-").reverse().join(".");
 return new Date(value).toLocaleString("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"short",timeStyle:"short"});
}
export function rotationBounds(from:unknown,to:unknown){return typeof from==="string"&&typeof to==="string"&&Number.isFinite(Date.parse(from))&&Number.isFinite(Date.parse(to))?`${rotationDate(from)} – ${rotationDate(to)}`:"Nie zapisano przedziału publikacji";}
export function rotationScope(province:BzpProvince,window:RegionalWindow){return `${BZP_PROVINCES[province]??province} · ${REGIONAL_WINDOWS[window]?.label??window}`;}
