import {expect,test} from "vitest";
import {buildAgendaIcs,foldIcsLine} from "../components/company/tender-agenda-ics";
import type {AgendaRow} from "../components/company/tender-agenda-view";
const id="10000000-0000-4000-8000-000000000001";
const row:AgendaRow={tenderId:id,title:"Łekno; drogi, \\ kanalizacja\r\nBEGIN:VEVENT",status:"new",kind:"offer",at:"2027-01-05T09:00:00+01:00",location_bucket:"inside"};
const stamp=new Date("2026-12-23T12:00:00Z");
const unfold=(text:string)=>text.replace(/\r\n /g,"");
test("UTC actual deadlines, text escaping, private transparent calendar, stable UID",()=>{
 const a=buildAgendaIcs([row,{...row,kind:"visit",at:"2027-01-04T08:30:00+01:00"}],stamp);
 expect(a.count).toBe(2);expect(a.skipped).toBe(0);
 const t=unfold(a.text);
 expect(t).toContain("DTSTART:20270105T080000Z\r\n");expect(t).toContain("DTSTART:20270104T073000Z\r\n");
 expect(t).toContain("DTSTAMP:20261223T120000Z");expect(t).toContain("CLASS:PRIVATE\r\nTRANSP:TRANSPARENT");expect(t).toContain("SUMMARY:Składanie ofert · Łekno\\; drogi\\, \\\\ kanalizacja\\nBEGIN:VEVENT");
 expect(t.match(/^BEGIN:VEVENT$/gm)).toHaveLength(2);expect(t).not.toContain("DTEND:");expect(t).not.toContain("VALARM");expect(t.endsWith("\r\n")).toBe(true);
 expect(buildAgendaIcs([{...row,at:"2027-01-06T09:00:00+01:00"}],stamp).text).toContain(`UID:tenderloop-${id}-offer@project-octopus`);
});
test("invalid dates, invalid ids, naive time, conflicts skipped; identical duplicate deduped",()=>{
 const rows=[row,row,{...row,kind:"questions" as const,at:"2027-01-05T09:00:00"},{...row,kind:"visit" as const,at:"2027-02-31T12:00:00Z"},{...row,tenderId:"bad"},{...row,kind:"visit" as const,at:"2027-01-04T24:00:00Z"}];
 const valid=buildAgendaIcs(rows,stamp);expect(valid.count).toBe(1);expect(valid.skipped).toBe(5);
 expect(buildAgendaIcs([row,{...row,at:"2027-01-07T09:00:00Z"}],stamp).count).toBe(0);
});
test("UTF-8 physical lines max 75 octets and codepoints intact",()=>{
 const line="SUMMARY:"+"Łąka 🌿".repeat(100);
 const folded=foldIcsLine(line);
 for(const l of folded.split("\r\n"))expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
 expect(unfold(folded)).toBe(line);
 expect(buildAgendaIcs([{...row,title:"łóń 🌿".repeat(120)}],stamp).text.split("\r\n").every(l=>new TextEncoder().encode(l).length<=75)).toBe(true);
});
