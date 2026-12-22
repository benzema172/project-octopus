import {describe,it,expect} from "vitest";
import {agendaGroups,agendaRowKey,buildAgendaQuery,assertAgenda,type AgendaFilters,type AgendaRow} from "../components/company/tender-agenda-view";
const filters:AgendaFilters={phase:"active",location:"local",q:"Łekno + 100%",radius:null,period:"upcoming",days:30,kind:"all"};
const row=(id:string,kind:AgendaRow["kind"],at:string):AgendaRow=>({tenderId:id,title:"Roboty",status:"new",kind,at,location_bucket:"inside"});
describe("Independent server deadline agenda UI",()=>{
 it("uses only agenda controls, with no case offer-deadline filter and opaque cursor",()=>{
  const p=new URLSearchParams(buildAgendaQuery(filters,30,"opaque cursor"));expect(p.get("format")).toBe("agenda");expect(p.get("phase")).toBe("active");expect(p.get("location")).toBe("local");expect(p.get("period")).toBe("upcoming");expect(p.get("days")).toBe("30");expect(p.get("kind")).toBe("all");expect(p.get("q")).toBe("Łekno + 100%");expect(p.get("cursor")).toBe("opaque cursor");expect(p.has("deadline")).toBe(false);expect(p.has("radius")).toBe(false);
  const next=new URLSearchParams(buildAgendaQuery({...filters,period:"past",kind:"questions",radius:150,days:90}));expect(next.get("period")).toBe("past");expect(next.get("kind")).toBe("questions");expect(next.get("radius")).toBe("150");
 });
 it("groups current rows by Warsaw calendar day without reordering server cursor order",()=>{
  const data=[row("a","questions","2027-01-03T23:15:00Z"),row("a","offer","2027-01-03T23:15:00Z"),row("b","visit","2027-01-04T11:00:00Z"),row("c","offer","2027-01-05T11:00:00Z")];
  const groups=agendaGroups(data);expect(groups.map(g=>g.key)).toEqual(["2027-01-04","2027-01-05"]);expect(groups[0].rows.map(r=>r.kind)).toEqual(["questions","offer","visit"]);expect(agendaRowKey(data[0])).not.toEqual(agendaRowKey(data[1]));
  expect(agendaGroups([...data].reverse()).flatMap(g=>g.rows).map(r=>r.tenderId)).toEqual(["c","b","a","a"]);
 });
 it("keeps legitimate same-time distinct date kinds but removes an exact duplicate",()=>{
  const a=row("case1","offer","2027-01-03T10:00:00Z"),b=row("case1","visit","2027-01-03T10:00:00Z");expect(agendaGroups([a,a,b]).flatMap(g=>g.rows)).toEqual([a,b]);
 });
 it("rejects a legacy index response, not treating missing date data as an empty agenda",()=>{
  expect(()=>assertAgenda({deadlines:[]})).toThrow("odrębnego terminarza");
 });
});
