import {describe,it,expect} from "vitest";
import {emptyExportBook,exportScope,exportId,eventPayload,readExportBook,setExportCategories,queueExportRows,prepareExport,attestExport,MAX_EXPORT_ROWS,MAX_EXPORT_ATTEMPTS,type ExportBook} from "../lib/tenders/process-export";
import type {ChangeRow} from "../lib/tenders/change-feed";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const scope=exportScope(id(1),id(2)),now="2026-12-27T07:00:00.000Z",later="2026-12-27T07:01:00.000Z";
const row=(n:number,p:Partial<ChangeRow>={}):ChangeRow=>({id:id(n),caseId:id(1000),title:"Tajny własny tytuł",status:"formal",category:"source",label:"Zmiana ogłoszenia",summary:"Tajne notatki 10000 zł",recordedAt:"2026-12-26T19:00:00.000Z",publishedAt:"2026-12-26T18:00:00.000Z",firstSeenAt:null,notificationAt:null,sourceUrl:"https://example.test/secret?token=private",before:"2027-01-02T08:00:00.000Z",after:"2027-01-03T08:00:00.000Z",action:"review",sourceType:"scanner",...p});
const get=<T extends {ok:boolean}>(r:T)=>{if(!r.ok)throw Error(JSON.stringify(r));return r as Extract<T,{ok:true}>;};
describe("bounded local process event outbox",()=>{
 it("selects only exact metadata, no title, private summary, prices, URLs, calendar deadlines or actor",()=>{
  const r=row(10),p=eventPayload(r,"crm")!;
  expect(p).toEqual({schema:1,id:exportId("crm",r.id),target:"crm",eventId:r.id,caseId:r.caseId,category:"source",kind:"notice_revision",recordedAt:r.recordedAt,publishedAt:r.publishedAt,sourceType:"scanner"});
  expect(eventPayload({...r,label:"Nieznany typ"},"crm")).toBeNull();expect(eventPayload({...r,id:"bad"},"crm")).toBeNull();expect(eventPayload({...r,publishedAt:"yesterday"},"crm")).toBeNull();
 });
 it("deduplicates within target, separates destinations, keeps immutable payload and rejects conflicting reuse",()=>{
  const r=row(10),b=emptyExportBook(scope),a=get(queueExportRows(b,"crm",[r],[r.id],now));
  expect(a.added).toBe(1);expect(a.book.revision).toBe(1);
  const same=get(queueExportRows(a.book,"crm",[r],[r.id],now));expect(same.added).toBe(0);expect(same.book).toBe(a.book);
  const both=get(queueExportRows(a.book,"messenger",[r],[r.id],now));expect(both.book.entries).toHaveLength(2);expect(both.book.entries[0].payload.id).not.toBe(both.book.entries[1].payload.id);
  expect(queueExportRows(both.book,"crm",[{...r,publishedAt:null}],[r.id],now).ok).toBe(false);
  expect(queueExportRows(b,"crm",[r,r],[r.id],now).ok).toBe(false);expect(queueExportRows(b,"crm",[r],[r.id,r.id],now).ok).toBe(false);
 });
 it("same event id, exact payload on retries; manual failure and delivery, no retry after receipt",()=>{
  const r=row(10),a=get(queueExportRows(emptyExportBook(scope),"crm",[r],[r.id],now)),eid=exportId("crm",r.id);
  expect(attestExport(a.book,eid,1,"delivered",now).ok).toBe(false);
  const first=get(prepareExport(a.book,"crm",[eid],now));expect(first.book.entries[0]).toMatchObject({state:"prepared",attempts:[{number:1,outcome:"prepared",resolvedAt:null}]});
  expect(prepareExport(first.book,"messenger",[eid],now).ok).toBe(false);
  const failed=get(attestExport(first.book,eid,1,"failed",later));
  const retry=get(prepareExport(failed.book,"crm",[eid],later));expect(retry.manifest.events).toEqual(first.manifest.events);expect(retry.manifest.preparedAt).not.toBe(first.manifest.preparedAt);
  expect(attestExport(retry.book,eid,1,"delivered",later).ok).toBe(false);
  const done=get(attestExport(retry.book,eid,2,"delivered",later));expect(done.book.entries[0].state).toBe("delivered");expect(prepareExport(done.book,"crm",[eid],later).ok).toBe(false);
  expect(readExportBook(done.book,scope)).toEqual(done.book);
 });
 it("settings distinguish destinations and never erase old queued events; stale selections fail",()=>{
  const b=emptyExportBook(scope),r=row(10),internal=row(11,{category:"internal",label:"Edycja karty",sourceType:"internal"});
  expect(queueExportRows(b,"crm",[internal],[internal.id],now).ok).toBe(false);
  const c=get(setExportCategories(b,"crm",["internal"])).book;
  expect(c.settings.messenger).toEqual(b.settings.messenger);
  expect(queueExportRows(c,"crm",[r],[r.id],now).ok).toBe(false);
  const q=get(queueExportRows(c,"crm",[internal],[internal.id],now)).book;
  const noCats=get(setExportCategories(q,"crm",[])).book;expect(noCats.entries).toEqual(q.entries);
  expect(queueExportRows(c,"crm",[],[internal.id],now).ok).toBe(false);expect(queueExportRows(c,"crm",[internal],[id(12)],now).ok).toBe(false);
  const p=get(prepareExport(noCats,"crm",[exportId("crm",internal.id)],now));expect(p.manifest.events).toHaveLength(1);
 });
 it("rejects malformed or cross-user storage, out of order attempts and caps without silent eviction",()=>{
  const r=row(10),a=get(queueExportRows(emptyExportBook(scope),"crm",[r],[r.id],now)).book,eid=exportId("crm",r.id);
  expect(readExportBook(a,exportScope(id(2),id(1)))).toBeNull();
  expect(readExportBook({...a,entries:[{...a.entries[0],payload:{...a.entries[0].payload,title:"secret"}}]},scope)).toBeNull();
  let b:ExportBook=a;for(let i=0;i<MAX_EXPORT_ATTEMPTS;i++)b=get(prepareExport(b,"crm",[eid],now)).book;
  expect(prepareExport(b,"crm",[eid],now).ok).toBe(false);expect(prepareExport(a,"crm",[eid],"2026-12-26T20:00:00.000Z").ok).toBe(false);
  const bulk:ExportBook={...a,entries:Array.from({length:MAX_EXPORT_ROWS},(_,i)=>({...a.entries[0],payload:eventPayload(row(i+100),"crm")!}))};expect(readExportBook(bulk,scope)).not.toBeNull();expect(queueExportRows(bulk,"crm",[r],[r.id],now).ok).toBe(false);
  expect(readExportBook({...a,entries:[a.entries[0],a.entries[0]]},scope)).toBeNull();
  expect(readExportBook({...b,entries:[{...b.entries[0],state:"delivered"}]},scope)).toBeNull();
 });
});
