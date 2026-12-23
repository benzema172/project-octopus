import {DEADLINE_LABELS} from "./tender-workspace-view";
import type {AgendaRow} from "./tender-agenda-view";

const encoder=new TextEncoder();
const stableId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const explicitInstant=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const keys=new Set(Object.keys(DEADLINE_LABELS));
/** Fold every physical content line to at most 75 UTF-8 octets (RFC 5545). */
export function foldIcsLine(line:string){
 let current="",size=0;const lines:string[]=[];
 for(const point of line){const bytes=encoder.encode(point).length;if(size+bytes>75){lines.push(current);current=" ";size=1;}current+=point;size+=bytes;}
 lines.push(current);return lines.join("\r\n");
}
export function escapeIcsText(value:string){
 return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,"").replace(/\\/g,"\\\\").replace(/\r\n|\r|\n/g,"\\n").replace(/;/g,"\\;").replace(/,/g,"\\,");
}
function utc(date:Date){
 if(!Number.isFinite(date.getTime()))return null;
 const year=date.getUTCFullYear();if(year<1||year>9999)return null;
 return date.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
}
function eventInstant(value:string){
 if(!explicitInstant.test(value))return null;
 const prefix=value.slice(0,10),day=new Date(prefix+"T00:00:00Z");
 if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==prefix)return null;
 // Reject rollover such as 24:00 even if Date.parse accepts it.
 if(Number(value.slice(11,13))>23||Number(value.slice(14,16))>59||Number(value.slice(17,19))>59)return null;
 return utc(new Date(value));
}
export function buildAgendaIcs(rows:readonly AgendaRow[],snapshot:Date){
 const stamp=utc(snapshot);if(!stamp)throw Error("Nieprawidłowa data eksportu.");
 const byUid=new Map<string,{row:AgendaRow;start:string}>();
 const conflicted=new Set<string>();
 for(const row of rows){
  if(!stableId.test(row.tenderId)||!keys.has(row.kind)||typeof row.title!=="string"||!row.title.trim())continue;
  const start=eventInstant(row.at);if(!start)continue;
  const uid=`tenderloop-${row.tenderId.toLowerCase()}-${row.kind}@project-octopus`;
  const previous=byUid.get(uid);
  if(previous&&(previous.start!==start||previous.row.title!==row.title)){conflicted.add(uid);continue;}
  if(!previous)byUid.set(uid,{row,start});
 }
 const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Project Octopus//TenderLoop Agenda//PL","CALSCALE:GREGORIAN"];
 let count=0;
 for(const [uid,{row,start}] of byUid){
  if(conflicted.has(uid))continue;
  lines.push("BEGIN:VEVENT",`UID:${uid}`,`DTSTAMP:${stamp}`,`DTSTART:${start}`,
   `SUMMARY:${escapeIcsText(DEADLINE_LABELS[row.kind]+" · "+row.title)}`,
   "DESCRIPTION:Termin z TenderLoop. Sprawdź aktualność w oficjalnym postępowaniu.",
   "CLASS:PRIVATE","TRANSP:TRANSPARENT","END:VEVENT");
  count++;
 }
 lines.push("END:VCALENDAR");
 return {text:lines.map(foldIcsLine).join("\r\n")+"\r\n",count,skipped:rows.length-count};
}
