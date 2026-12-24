import {it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
const ws="10000000-0000-4000-8000-000000000001",other="10000000-0000-4000-8000-000000000002",actor="10000000-0000-4000-8000-000000000003";
const now="2026-12-24T12:00:00Z",version="2026-12-23T12:00:00Z",reference="ocds-148610-232729f6-e399-4e44-aaf5-20aa40b8c89b";
const source=(id:string)=>"https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/id/"+id;
const originalId="2026/BZP 00562767/01";
const data={external_id:originalId,reference,title:"Boisko w Wysokiej",buyer:"Gmina Wysoka",source_url:source("08df4bc2-a819-f223-9ef4-5c0001e7ffce"),procedure_url:"https://ezamowienia.gov.pl/mp-client/search/list/"+reference,
 published_at:"2026-11-26T13:39:12Z",original_deadline:"2026-12-11T09:00:00Z",effective_deadline:"2026-12-29T09:00:00Z",original_sha256:"a".repeat(64),work_location:"Wysoczka",latitude:53.1805,longitude:17.0975,location_accuracy_km:0.4,
 distance_km:41.97,location_registry:"GUGiK ULDK / EGiB; 301909_5.0012.157",parcel:{id:"301909_5.0012.157",sha256:"b".repeat(64),sourceUrl:"https://uldk.gugik.gov.pl/?request=GetParcelByIdOrNr&id=301909_5.0012.157"},revisions:[
 {id:"2026/BZP 00584801/01",prior:originalId,sourceUrl:source("08df552c-49b7-4903-70de-23000162639d"),publishedAt:"2026-12-08T13:08:01Z",before:"2026-12-11T09:00:00Z",after:"2026-12-18T09:00:00Z",sha256:"c".repeat(64),scopeReviewRequired:false},
 {id:"2026/BZP 00603674/01",prior:originalId,sourceUrl:source("08df5c26-c8cb-bd0d-2a2b-3b0001da8a77"),publishedAt:"2026-12-17T10:16:15Z",before:"2026-12-18T09:00:00Z",after:"2026-12-29T09:00:00Z",sha256:"d".repeat(64),scopeReviewRequired:false}]};
it("atomic BZP admission checks scope, history, existing/deferred, role and rollback; independent global budget",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
  for(const file of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222224500_tenderloop_deferred_discovery.sql","20261224103000_tenderloop_atomic_source_revision.sql","20261224153000_tenderloop_bzp_deadline_chain.sql","20261224165000_tenderloop_bzp_exact_recovery.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[ws,other]);await db.query("insert into public.tender_settings(workspace_id,enabled,radius_km,sources,updated_at) values($1,true,60,array['bzp'],$2)",[ws,version]);
  const admit=async(d:unknown=data,workspace=ws,v=version)=>(await db.query<{r:{state:string;id?:string}}>("select public.admit_bzp_recovery($1,$2,$3,$4,$5::jsonb) r",[workspace,actor,v,now,JSON.stringify(d)])).rows[0].r;
  const counts=async()=> (await db.query<{c:number;e:number}>("select (select count(*)::int from public.tender_cases) c,(select count(*)::int from public.tender_events) e")).rows[0];
  const claim=async(workspace=ws)=>(await db.query<{r:{state:string}}>("select public.claim_bzp_exact_recovery($1) r",[workspace])).rows[0].r;
  await db.exec("set role service_role");expect(await claim(other)).toEqual({state:"profile"});
  await db.query("insert into public.tender_scan_runs(workspace_id,run_key,status) values($1,'test','running')",[ws]);
  expect(await claim()).toEqual({state:"scan_window"});await db.query("delete from public.tender_scan_runs where workspace_id=$1",[ws]);
  const checked=await claim();if(checked.state==="claimed")expect(await claim()).toEqual({state:"cooldown"});else expect(checked.state).toBe("scan_window");
  expect(await admit(data,other)).toEqual({state:"profile_changed"});expect(await admit(data,ws,"2026-12-23T11:00:00Z")).toEqual({state:"profile_changed"});
  await expect(admit({...data,revisions:[data.revisions[1]]})).rejects.toThrow("Invalid BZP linked revision");
  expect(await counts()).toEqual({c:0,e:0});
  await db.exec("reset role;create function public.reject_bzp_event() returns trigger language plpgsql as $$begin if new.kind='bzp_recovery_evidence' then raise exception 'test atomic rollback';end if;return new;end$$;create trigger reject_bzp_event before insert on public.tender_events for each row execute function public.reject_bzp_event();set role service_role");
  await expect(admit()).rejects.toThrow("test atomic rollback");expect(await counts()).toEqual({c:0,e:0});
  await db.exec("reset role;drop trigger reject_bzp_event on public.tender_events;set role service_role");
  const saved=await admit();expect(saved.state).toBe("created");expect(await counts()).toEqual({c:1,e:5});expect(await admit()).toEqual({state:"existing",id:saved.id});
  expect((await db.query("select external_id,revision_key,status,offer_deadline::text from public.tender_cases")).rows[0]).toMatchObject({external_id:originalId,revision_key:data.revisions[1].id,status:"new"});
  await db.exec("reset role;set role authenticated");await expect(admit()).rejects.toThrow();await expect(claim()).rejects.toThrow();
 }finally{await db.close();}
},30000);
