/** Explicitly opt-in, read-only provider CSV adapter. Not wired to any scanner or scheduler.
 * Provider publishes only the preceding complete hour; not a historical archive.
 * See docs/tenderloop-open-nexus.md. Never retain the contact fields or raw CSV.
 */
import type {TenderFeedNotice} from "./scanner";
import {extractWorksite} from "./worksite";
export const OPEN_NEXUS_CSV_URL="https://platformazakupowa.pl/transakcje-ON-eksport.csv";
export const OPEN_NEXUS_ATTRIBUTION="Źródło: platformazakupowa.pl; składanie ofert odbywa się na platformie.";
export const OPEN_NEXUS_MAX_BYTES=4*1024*1024;
export const OPEN_NEXUS_MAX_ROWS=2000;
const SOURCE="open_nexus";
const HOUR=3600000;
const HEADER=["data_rozpoczecia","data_zakonczenia","firma_wystawiajaca","nazwisko_i_imie_wystawiajacego","email","telefon","nazwa","link","termin_platnosci","najwczesniejszy_termin_dostawy","napozniejszy_termin_dostawy","opcja_transportu","adres_dostawy","wymagania_dodatkowe","opis_dodatkowy_ON","przedmiot_zapytania","id_zapytania","opis_i_specyfikacja"] as const;
const safeIndexes=new Set([0,1,2,6,7,16,17]);
const warsaw=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Warsaw",timeZoneName:"longOffset"});
export type OpenNexusNotice=TenderFeedNotice & {source:typeof SOURCE; source_attribution:string; procedure_start_at:string; observed_at:string};
export type OpenNexusCoverage={windowStart:string;windowEnd:string;freshness:"verified"|"stale"|"unknown";sourceModifiedAt:string|null;missedHours:number|null};
export type OpenNexusResult={notices:OpenNexusNotice[];coverage:OpenNexusCoverage;status:"ok"|"partial"|"error"|"disabled";reason?:string;counts:{rows:number;accepted:number;rejected:number;duplicates:number}};
export function openNexusCoverage(now:Date,lastModified?:string|null,previousWindowStart?:string|null):OpenNexusCoverage{
 const at=now.valueOf(); if(!Number.isFinite(at))throw new Error("Nieprawidłowy czas odczytu");
 const end=Math.floor(at/HOUR)*HOUR,start=end-HOUR,mod=Date.parse(lastModified??"");
 const prev=Date.parse(previousWindowStart??"");
 return {windowStart:new Date(start).toISOString(),windowEnd:new Date(end).toISOString(),
  freshness:!Number.isFinite(mod)?"unknown":mod>=end-5*60000&&mod<=at?"verified":"stale",sourceModifiedAt:Number.isFinite(mod)?new Date(mod).toISOString():null,
  missedHours:Number.isFinite(prev)&&prev%HOUR===0&&prev<=start?Math.max(0,(start-prev)/HOUR-1):null};
}
function blank(coverage:OpenNexusCoverage,status:OpenNexusResult["status"],reason?:string):OpenNexusResult{return {notices:[],coverage,status,...(reason&&{reason}),counts:{rows:0,accepted:0,rejected:0,duplicates:0}};}
/** Civil time, no implicit server-local timezone; reject DST overlap/gap and invalid dates. */
export function openNexusWarsawTimestamp(value:string):string|undefined{
 const m=/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(value.trim());if(!m)return;
 const civil=`${m[1]}T${m[2]}`;const probe=new Date(civil+"Z");if(!Number.isFinite(probe.valueOf())||probe.toISOString().slice(0,19)!==civil)return;
 const matches=["+01:00","+02:00"].flatMap(o=>{const d=new Date(civil+o);return warsaw.formatToParts(d).find(p=>p.type==="timeZoneName")?.value===`GMT${o}`?[d.toISOString()]:[];});
 return matches.length===1?matches[0]:undefined;
}
/** Strict quoted CSV. Header literal verified against the official sample. All
 * other fields are skipped while scanning; notably person, email and phone.
 * No error includes a field value or provider body. Quoted newlines are legal.
 */
function parseSafeRows(text:string):{rows:string[][];rowCount:number}{
 const rows:string[][]=[];let row:string[]=[],field="",col=0,mode:"plain"|"quoted"|"after"="plain",rowCount=0,active=false;
 const capture=()=>rowCount===0||safeIndexes.has(col);
 const add=(c:string)=>{if(capture()){field+=c;if(field.length>512*1024)throw new Error("Zbyt duże pole CSV");}};
 const endField=()=>{if(col>=HEADER.length)throw new Error("Nieoczekiwana liczba kolumn CSV");row[col]=capture()?field:"";col++;field="";mode="plain";};
 const endRow=()=>{endField();if(col!==HEADER.length)throw new Error("Nieoczekiwana liczba kolumn CSV");if(rowCount===0){if(!HEADER.every((h,i)=>h===row[i]))throw new Error("Nieznany nagłówek CSV");}else{if(rows.length>=OPEN_NEXUS_MAX_ROWS)throw new Error("Limit wierszy CSV");rows.push(row);}rowCount++;row=[];col=0;active=false;};
 for(let i=0;i<text.length;i++){
  const c=text[i];active=true;
  if(mode==="quoted"){if(c==='"'){if(text[i+1]==='"'){add('"');i++;}else mode="after";}else add(c);continue;}
  if(c===","){endField();continue;}
  if(c==="\r"||c==="\n"){if(c==="\r"&&text[i+1]==="\n")i++;endRow();continue;}
  if(mode==="after")throw new Error("Nieprawidłowy cudzysłów CSV");
  if(c==='"'){if(field.length||!(i===0||text[i-1]===","||text[i-1]==="\r"||text[i-1]==="\n"))throw new Error("Nieprawidłowy cudzysłów CSV");mode="quoted";continue;}
  add(c);
 }
 if(mode==="quoted")throw new Error("Niedomknięte pole CSV");if(active)endRow();return {rows,rowCount:rows.length};
}
function officialProcedureLink(raw:string,id:string):string|undefined{
 try{const u=new URL(raw.trim());if(u.origin!=="https://platformazakupowa.pl"||u.username||u.password||u.search||u.hash||u.pathname!==`/transakcja/${id}`)return;return u.href;}catch{return;}
}
function cleanText(s:string):string{return s.replace(/<[^<>]{0,1000}>/g," ").replace(/&(?:nbsp|#160);/gi," ").replace(/\s+/gu," ").trim();}
// Do not consume contact/administrative segments as scope. The field is a
// free-form object specification, not a designated geographical field.
function scopeEvidence(spec:string):string{
 return spec.replace(/<\/(?:p|div|li)>|<br\s*\/?\s*>/gi,"\n").split(/\r?\n|;|(?<=[.!?])\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ])/u).map(cleanText)
  .filter(s=>!/(?:kontakt|korespondencj|składani[aeu] ofert|otwarci[aeu] ofert|siedzib|adres dostawy|faktur|zamawiający mieści|tel\.|e-mail)/iu.test(s)&&/(?:miejsce (?:realizacji|wykonania|świadczenia)|lokalizacja inwestycji|adres inwestycji|zlokalizowan|położon|robot[ay]|budow|przebudow|rozbudow|remon|moderniz|montaż|instalac|kanaliz|wodociąg|wykop)/iu.test(s)).join("; ").slice(0,10000);
}
export function parseOpenNexusHourly(data:Uint8Array,input:{now:Date;lastModified?:string|null;previousWindowStart?:string|null}):OpenNexusResult{
 const coverage=openNexusCoverage(input.now,input.lastModified,input.previousWindowStart);
 if(data.byteLength>OPEN_NEXUS_MAX_BYTES)return blank(coverage,"error","Limit rozmiaru CSV");
 if(coverage.freshness!=="verified")return blank(coverage,"partial",coverage.freshness==="stale"?"Plik nie jest z bieżącego okna godzinowego":"Brak wiarygodnego czasu aktualizacji pliku");
 let parsed:ReturnType<typeof parseSafeRows>;
 try{const text=new TextDecoder("utf-8",{fatal:true}).decode(data);if(!text.trim())return blank(coverage,coverage.missedHours===0?"ok":"partial","Pusty plik: brak nowych postępowań w ostatniej godzinie");parsed=parseSafeRows(text);}
 catch{return blank(coverage,"error","Niezgodny lub przekraczający limit format CSV");}
 const byId=new Map<string,{notice:OpenNexusNotice;fingerprint:string}>();const blocked=new Set<string>();let rejected=0,duplicates=0;
 for(const row of parsed.rows){
  const id=row[16].trim(),url=officialProcedureLink(row[7],id),start=openNexusWarsawTimestamp(row[0]),end=openNexusWarsawTimestamp(row[1]);
  const title=cleanText(row[6]),buyer=cleanText(row[2]);
  if(!/^\d{1,15}$/.test(id)||!url||!start||!end||Date.parse(end)<Date.parse(start)||!title||title.length>1000||buyer.length>500){rejected++;continue;}
  if(blocked.has(id)){rejected++;continue;}
  const geo=extractWorksite({title,scope:scopeEvidence(row[17])});
  const notice:OpenNexusNotice={source:SOURCE,external_id:id,reference:id,title,buyer,source_url:url,procedure_url:url,offer_deadline:end,procedure_start_at:start,observed_at:input.now.toISOString(),source_attribution:OPEN_NEXUS_ATTRIBUTION,...geo};
  const fingerprint=JSON.stringify(notice),existing=byId.get(id);
  if(existing){if(existing.fingerprint===fingerprint)duplicates++;else{byId.delete(id);blocked.add(id);rejected+=2;}continue;}
  byId.set(id,{notice,fingerprint});
 }
 const notices=[...byId.values()].map(x=>x.notice);
 return {notices,coverage,status:rejected||coverage.missedHours!==0?"partial":"ok",...(rejected?{reason:"Odrzucone niezgodne lub sprzeczne rekordy"}:coverage.missedHours!==0?{reason:"Brak pełnego dowodu ciągłości wcześniejszych godzin"}:{}),counts:{rows:parsed.rowCount,accepted:notices.length,rejected,duplicates}};
}
/** No scheduler, no implicit provider request, one GET, never follow redirects. */
export async function fetchOpenNexusHourly(input:{enabled:boolean;now:Date;previousWindowStart?:string|null;fetchImpl?:typeof fetch}):Promise<OpenNexusResult>{
 const unknown=openNexusCoverage(input.now,null,input.previousWindowStart);if(!input.enabled)return blank(unknown,"disabled");
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await (input.fetchImpl??fetch)(OPEN_NEXUS_CSV_URL,{method:"GET",redirect:"error",cache:"no-store",headers:{Accept:"text/csv","Cache-Control":"no-cache, max-age=0"},signal:controller.signal});
  if(!response.ok||!/^text\/csv(?:;|$)/i.test(response.headers.get("content-type")??"")||!response.body)return blank(unknown,"error","CSV niedostępny lub nieoczekiwany typ odpowiedzi");
  const headerSize=Number(response.headers.get("content-length"));if(headerSize>OPEN_NEXUS_MAX_BYTES){await response.body.cancel();return blank(unknown,"error","Limit rozmiaru CSV");}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let bytes=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>OPEN_NEXUS_MAX_BYTES){await reader.cancel();return blank(unknown,"error","Limit rozmiaru CSV");}chunks.push(value);}}finally{reader.releaseLock();}
  const data=new Uint8Array(bytes);let offset=0;for(const c of chunks){data.set(c,offset);offset+=c.length;}
  try{return parseOpenNexusHourly(data,{now:input.now,previousWindowStart:input.previousWindowStart,lastModified:response.headers.get("last-modified")});}finally{data.fill(0);for(const c of chunks)c.fill(0);}
 }catch{return blank(unknown,"error","Nie udało się odczytać oficjalnego CSV");}finally{clearTimeout(timeout);}
}
