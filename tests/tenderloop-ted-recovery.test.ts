import {describe,expect,it} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import {fetchRecoveryXml,prepareTedRecovery,recoveryId,type RecoveryXml,type RecoverySettings} from "../lib/tenders/ted-recovery";
import {defaults} from "../lib/tenders/policy";
const now=new Date("2026-12-24T12:00:00Z");
const profile:RecoverySettings={...defaults,enabled:true,sources:["ted"],radius_km:60,updated_at:"2026-12-24T10:00:00Z"};
const original:RecoveryXml={sha256:"a".repeat(64),sourceUrl:"https://ted.europa.eu/pl/notice/1234-2026/xml",candidate:{id:"1234-2026",printedId:"00001234-2026",procedure:"bf74fb1b-b9d6-4986-b927-c070829cff32",form:"competition",prior:null,publicationDate:"2026-12-22",gazette:"248/2026",title:"Budowa sieci wodociągowej w Swarzędzu",buyer:"Gmina",cpv:["45231300"],performanceNuts:["PL418"],cityProc:["Swarzędz"],cityLots:["Swarzędz"],description:"",descriptionTruncated:false,officialPlacesComplete:true,deadline:"2027-01-05T08:00:00.000Z",lotCount:1,lotDeadlineConflict:false,estimatedValuePln:1000000}};
const change:RecoveryXml={...original,sha256:"b".repeat(64),candidate:{...original.candidate,id:"1235-2026",printedId:"00001235-2026",form:"change",prior:original.candidate.id,publicationDate:"2026-12-23",gazette:"249/2026",deadline:"2027-01-07T08:00:00.000Z"}};
describe("exact TED recovery preview",()=>{
 it("binds original and directly linked later change, real place and scope, and stable confirmation digest",()=>{
  const r=prepareTedRecovery(original,change,profile,now);
  expect(r).toMatchObject({worksite:"Swarzędz",deadline:change.candidate.deadline,distanceKm:44.97,estimatedValue:1000000});
  expect(r.data.revision).toMatchObject({id:change.candidate.id,prior:original.candidate.id,deadline:change.candidate.deadline});
  expect(prepareTedRecovery(original,change,profile,new Date(now.valueOf()+1000)).digest).toBe(r.digest);
  expect(prepareTedRecovery(original,{...change,sha256:"c".repeat(64)},profile,now).digest).not.toBe(r.digest);
  expect(recoveryId("00001234-2026")).toBe("1234-2026");
 });
 it("rejects change-as-original, wrong prior/procedure, ambiguous lot/worksite, expired deadline and outside scope",()=>{
  for(const [o,c,p] of [
   [change,null,profile],[original,{...change,candidate:{...change.candidate,prior:"9999-2026"}},profile],
   [original,{...change,candidate:{...change.candidate,procedure:"bf74fb1b-b9d6-4986-b927-c070829cff33"}},profile],
   [original,{...change,candidate:{...change.candidate,publicationDate:"2026-12-22"}},profile],
   [{...original,candidate:{...original.candidate,officialPlacesComplete:false}},null,profile],
   [{...original,candidate:{...original.candidate,lotDeadlineConflict:true}},null,profile],
   [{...original,candidate:{...original.candidate,deadline:"2026-12-23T09:00:00Z"}},null,profile],
   [original,null,{...profile,radius_km:40}],
  ] as const)expect(()=>prepareTedRecovery(o,c,p,now)).toThrow();
 });
 it("strict URL and MIME; no redirect, no retries and bounded XML response",async()=>{
  let calls=0;
  await expect(fetchRecoveryXml("00001234-2026",async(url,init)=>{calls++;expect(url).toBe("https://ted.europa.eu/pl/notice/1234-2026/xml");expect(init?.redirect).toBe("error");return new Response("<html/>",{headers:{"content-type":"text/html"}});})).rejects.toThrow();
  expect(calls).toBe(1);await expect(fetchRecoveryXml("https://evil.test/",async()=>{throw new Error("called");})).rejects.toThrow(/numer publikacji/);
  await expect(fetchRecoveryXml("1234-2026",async()=>new Response(new Uint8Array(2_000_001),{headers:{"content-type":"application/xml"}}))).rejects.toThrow(/2 MB/);
 });
});
it("atomic source admission, canonical index, existing/deferred and cross-tenant guards, rollback on audit failure",async()=>{
 const db=new PGlite(),ws="10000000-0000-4000-8000-000000000001",other="10000000-0000-4000-8000-000000000002",actor="10000000-0000-4000-8000-000000000003";
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
  for(const file of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222224500_tenderloop_deferred_discovery.sql","20261224103000_tenderloop_atomic_source_revision.sql","20261224124000_tenderloop_ted_exact_recovery.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[ws,other]);await db.query("insert into public.tender_settings(workspace_id,enabled,radius_km,sources,updated_at) values($1,true,60,array['ted'],$2)",[ws,profile.updated_at]);
  const r=prepareTedRecovery(original,change,profile,now);
  const admit=async(data:unknown=r.data,workspace=ws,version=profile.updated_at)=>(await db.query<{r:{state:string;id?:string}}>("select public.admit_ted_recovery($1,$2,$3,$4,$5::jsonb) r",[workspace,actor,version,now.toISOString(),JSON.stringify(data)])).rows[0].r;
  const counts=async()=> (await db.query<{c:number;e:number}>("select (select count(*)::int from public.tender_cases) c,(select count(*)::int from public.tender_events) e")).rows[0];
  await db.exec("set role service_role");expect(await admit(r.data,other)).toEqual({state:"profile_changed"});
  expect(await admit(r.data,ws,"2026-12-24T09:59:00Z")).toEqual({state:"profile_changed"});
  expect(await counts()).toEqual({c:0,e:0});
  await db.exec("reset role;create function public.reject_recovery_event() returns trigger language plpgsql as $$begin if new.kind='ted_recovery_evidence' then raise exception 'test atomic rollback';end if;return new;end$$;create trigger reject_recovery_event before insert on public.tender_events for each row execute function public.reject_recovery_event();set role service_role");
  await expect(admit()).rejects.toThrow("test atomic rollback");expect(await counts()).toEqual({c:0,e:0});
  await db.exec("reset role;drop trigger reject_recovery_event on public.tender_events;set role service_role");
  const saved=await admit();expect(saved.state).toBe("created");expect(await counts()).toEqual({c:1,e:3});
  expect(await admit()).toEqual({state:"existing",id:saved.id});
  expect((await db.query("select external_id,revision_key,status,offer_deadline::text from public.tender_cases")).rows[0]).toMatchObject({external_id:"1234-2026",revision_key:"1235-2026",status:"new"});
  await expect(db.query("insert into public.tender_cases(workspace_id,title,source,external_id) values($1,'duplicate','ted','00001234-2026')",[ws])).rejects.toThrow();
  await db.exec("reset role;set role authenticated");await expect(admit()).rejects.toThrow();
 }finally{await db.close();}
},30000);
