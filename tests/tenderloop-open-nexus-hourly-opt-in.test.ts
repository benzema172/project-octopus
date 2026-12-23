import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
test("hourly source dispatch requires separate workspace consent, never global bit; one hourly reservation and revocation",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
  create table public.workspaces(id uuid primary key);insert into public.workspaces values('${A}'),('${B}');
  create table public.tender_settings(workspace_id uuid primary key references public.workspaces(id),enabled boolean);
  insert into public.tender_settings values('${A}',true),('${B}',true);
  create table public.tender_scan_runs(id uuid primary key,workspace_id uuid,run_key text,status text,created_at timestamptz);`);
  for(const name of ["20261223001000_tenderloop_open_nexus_cache.sql","20261223143000_tenderloop_open_nexus_schedule.sql","20261223150000_tenderloop_open_nexus_daily.sql","20261223151000_tenderloop_open_nexus_hourly_opt_in.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
  const call=async<T>(sql:string,args:unknown[]=[])=> (await db.query<{r:T}>(sql,args)).rows[0].r;
  const claim=(t:string)=>call<{state:string;windowStart?:string;token?:string}>("select public.claim_tender_open_nexus_hourly_at($1) r",[t]);
  const dispatch=(t:string)=>call<boolean>("select public.claim_tender_open_nexus_dispatch_at($1) r",[t]);
  const now=new Date(),hour=Math.floor(now.valueOf()/3600000)*3600000,at=(minute:number,offset=0)=>new Date(hour+offset*3600000+minute*60000).toISOString();
  await call("select public.set_tender_open_nexus_capture_enabled(true) r");
  expect(await claim(at(5))).toEqual({state:"disabled"});
  expect(await dispatch(at(5))).toBe(false);
  await call("select public.set_tender_open_nexus_daily($1,true) r",[A]);
  expect(await claim(at(5))).toEqual({state:"disabled"});
  expect(await dispatch(at(5))).toBe(false);
  await call("select public.set_tender_open_nexus_hourly($1,true) r",[A]);
  await call("select public.set_tender_open_nexus_hourly($1,true) r",[B]);
  expect(await dispatch(at(4))).toBe(false);
  expect(await dispatch(at(11))).toBe(false);
  expect(await claim(at(4))).toEqual({state:"disabled"});
  expect(await claim(at(16))).toEqual({state:"disabled"});
  expect(await dispatch(at(5))).toBe(true);
  expect(await dispatch(at(7))).toBe(false);
  const c=await claim(at(10));expect(c.state).toBe("claimed");
  expect(c).not.toHaveProperty("workspaceId");
  expect(await claim(at(11))).toMatchObject({state:"duplicate",status:"running"});
  expect(await call("select daily_workspace_id::text r from public.tender_open_nexus_capture_hours")).toBe(A);
  expect(await call("select hourly_capture r from public.tender_open_nexus_capture_hours")).toBe(true);
  // Change while inflight cancels finish, not a duplicate GET via another firm.
  await call("select public.set_tender_open_nexus_hourly($1,false) r",[A]);
  expect(await call("select public.finish_tender_open_nexus_hour($1,$2,'error','unknown',null,0,0,0,'[]'::jsonb) r",[c.windowStart,c.token])).toMatchObject({state:"cancelled"});
  expect(await claim(at(12))).toMatchObject({state:"duplicate",status:"cancelled"});
  await db.exec(`update public.tender_settings set enabled=false where workspace_id='${B}'`);
  expect(await claim(at(5,1))).toEqual({state:"disabled"});
  expect(await dispatch(at(5,1))).toBe(false);
  expect(await call("select public.tender_open_nexus_coverage(1) r")).toMatchObject({enabled:false,workspaceOptInRequired:true});
  for(const role of ["anon","authenticated"]){
    await db.exec(`reset role;set role ${role}`);
    await expect(call("select public.set_tender_open_nexus_hourly($1,true) r",[A])).rejects.toMatchObject({code:"42501"});
    await expect(call("select public.claim_tender_open_nexus_hour() r")).rejects.toMatchObject({code:"42501"});
    await expect(dispatch(at(5,1))).rejects.toMatchObject({code:"42501"});
  }
  await db.exec("reset role;set role service_role");
  await expect(claim(at(5,1))).rejects.toMatchObject({code:"42501"});
  await expect(dispatch(at(5,1))).rejects.toMatchObject({code:"42501"});
  await expect(call("select public.set_tender_open_nexus_capture_enabled(true) r")).rejects.toMatchObject({code:"42501"});
  expect(await call("select public.claim_tender_open_nexus_hour() r")).toEqual({state:"disabled"});
 }finally{await db.close();}
},20000);

test("operator installer is idempotent and only writes one named scheduler job, stores no secret",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create schema cron;create schema vault;create table vault.decrypted_secrets(name text);
   create table cron.job(jobid bigint generated always as identity,jobname text,username text default current_user,database text default current_database(),active boolean default true,schedule text,command text);
   insert into cron.job(jobname,schedule,command) values('existing-bzp','0 19 * * *','daily command');
   create function cron.schedule(n text,s text,c text) returns bigint language plpgsql as $$declare v bigint;begin insert into cron.job(jobname,schedule,command) values(n,s,c) returning jobid into v;return v;end$$;
   create function cron.alter_job(job_id bigint, schedule text default null, command text default null, active boolean default null) returns void language plpgsql as $$begin update cron.job j set schedule=alter_job.schedule,command=alter_job.command,active=alter_job.active where jobid=job_id; end$$;
  `);
  const raw=await readFile(new URL("../docs/tenderloop-open-nexus-hourly-operator.sql",import.meta.url),"utf8");
  await expect(db.exec(raw)).rejects.toThrow(/verified production hostname/i);
  const installer=raw.replace("constant text := 'VERIFIED_PRODUCTION_HOST'","constant text := 'octopus.example.test'");
  await db.exec(installer);await db.exec(installer);
  const rows=(await db.query<{jobname:string;schedule:string;command:string}>("select jobname,schedule,command from cron.job order by jobname")).rows;
  expect(rows).toHaveLength(2);expect(rows[0]).toEqual({jobname:"existing-bzp",schedule:"0 19 * * *",command:"daily command"});
  expect(rows[1]).toMatchObject({jobname:"tenderloop-open-nexus-hourly",schedule:"5 * * * *"});
  expect(rows[1].command).toContain("https://octopus.example.test/api/cron/tenderloop-open-nexus");
  expect(rows[1].command.indexOf("claim_tender_open_nexus_dispatch")).toBeLessThan(rows[1].command.indexOf("vault.decrypted_secrets"));
  expect(rows[1].command).not.toContain("CRON_SECRET");
 }finally{await db.close();}
},20000);
