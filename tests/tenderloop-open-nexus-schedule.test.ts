import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
const base="../supabase/migrations/20261223001000_tenderloop_open_nexus_cache.sql",migration="../supabase/migrations/20261223143000_tenderloop_open_nexus_schedule.sql";
test("inert global schedule, explicit operator opt-in, hourly dedup, missed hours, honest coverage and privilege separation",async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;");
  await db.exec(await readFile(new URL(base,import.meta.url),"utf8"));
  await db.exec(await readFile(new URL(migration,import.meta.url),"utf8"));
  const call=async<T>(sql:string,args:unknown[]=[])=> (await db.query<{r:T}>(sql,args)).rows[0].r;
  const claim=(timestamp:string)=>call<boolean>("select public.claim_tender_open_nexus_dispatch_at($1) r",[timestamp]);
  const coverage=()=>call("select public.tender_open_nexus_coverage(1) r");
  expect(await coverage()).toMatchObject({enabled:false,schedulerInstalled:false,schedulerState:"missing",windows:[{state:"not_captured",rowCount:null}]});
  expect(await claim("2026-12-23T16:05:00Z")).toBe(false);
  await db.exec("create schema cron;create table cron.job(jobname text,active boolean);insert into cron.job values('other-job',true),('tenderloop-open-nexus-hourly',false)");
  expect(await coverage()).toMatchObject({enabled:false,schedulerInstalled:true,schedulerState:"inactive"});
  await db.exec("update cron.job set active=true where jobname='tenderloop-open-nexus-hourly'");
  expect(await coverage()).toMatchObject({enabled:false,schedulerInstalled:true,schedulerState:"active"});
  expect(await claim("2026-12-23T16:05:00Z")).toBe(false);
  await call("select public.set_tender_open_nexus_capture_enabled(true) r");
  expect(await claim("2026-12-23T16:04:59Z")).toBe(false);
  expect(await claim("2026-12-23T16:11:00Z")).toBe(false);
  expect(await claim("2026-12-23T16:05:00Z")).toBe(true);
  expect(await claim("2026-12-23T16:07:00Z")).toBe(false);
  expect(await claim("2026-12-23T17:09:00Z")).toBe(true);
  expect(await claim("2026-12-23T17:10:00Z")).toBe(false);
  await db.exec("insert into public.tender_open_nexus_capture_hours(window_start) values('2026-12-23 17:00:00+00')");
  expect(await claim("2026-12-23T18:05:00Z")).toBe(false);
  expect(await call("select count(*)::int r from public.tender_open_nexus_public_notices")).toBe(0);
  await db.exec("set role service_role");
  await expect(claim("2026-12-23T19:05:00Z")).rejects.toMatchObject({code:"42501"});
  expect(await coverage()).toMatchObject({enabled:true,schedulerState:"active"});
  await call("select public.set_tender_open_nexus_capture_enabled(false) r");
  expect(await call("select public.claim_tender_open_nexus_dispatch() r")).toBe(false);
  await expect(db.exec("select last_dispatch_hour from public.tender_open_nexus_capture_config")).rejects.toMatchObject({code:"42501"});
  for(const role of ["anon","authenticated"]){
    await db.exec(`reset role;set role ${role}`);
    await expect(coverage()).rejects.toMatchObject({code:"42501"});
    await expect(call("select public.tender_open_nexus_scheduler_status() r")).rejects.toMatchObject({code:"42501"});
    await expect(call("select public.claim_tender_open_nexus_dispatch() r")).rejects.toMatchObject({code:"42501"});
    await expect(call("select public.set_tender_open_nexus_capture_enabled(true) r")).rejects.toMatchObject({code:"42501"});
  }
 }finally{await db.close();}
},20000);
