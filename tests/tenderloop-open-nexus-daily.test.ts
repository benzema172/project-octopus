import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test,vi} from "vitest";
import {captureDailyOpenNexus} from "../lib/tenders/open-nexus-daily";
vi.mock("server-only",()=>({}));
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002",RA="20000000-0000-4000-8000-000000000001",RB="20000000-0000-4000-8000-000000000002";
const now="2027-01-03T19:05:00Z";
test("daily opt-in requires real running scan, UTC hour global dedup, no global enable and cancellation on revocation",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
  create table public.workspaces(id uuid primary key);insert into public.workspaces values('${A}'),('${B}');
  create table public.tender_settings(workspace_id uuid primary key references public.workspaces(id),enabled boolean);
  insert into public.tender_settings values('${A}',true),('${B}',true);
  create table public.tender_scan_runs(id uuid primary key,workspace_id uuid,run_key text,status text,created_at timestamptz);
  insert into public.tender_scan_runs values('${RA}','${A}','daily:2027-01-03','running','2027-01-03T19:04:59Z'),('${RB}','${B}','daily:2027-01-03','running','2027-01-03T19:04:59Z');`);
  for(const name of ["20261223001000_tenderloop_open_nexus_cache.sql","20261223143000_tenderloop_open_nexus_schedule.sql","20261223150000_tenderloop_open_nexus_daily.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
  const call=async<T>(sql:string,args:unknown[]=[])=> (await db.query<{r:T}>(sql,args)).rows[0].r;
  const claim=(w:string,r:string,t=now)=>call<{state:string;token?:string;windowStart?:string}>("select public.claim_tender_open_nexus_daily_at($1,$2,$3) r",[w,r,t]);
  expect(await claim(A,RA)).toEqual({state:"disabled"});
  await call("select public.set_tender_open_nexus_daily($1,true) r",[A]);
  expect(await claim(B,RB)).toEqual({state:"disabled"});
  expect(await claim(A,RB)).toEqual({state:"disabled"});
  expect(await claim(A,RA,"2027-01-03T18:05:00Z")).toEqual({state:"disabled"});
  expect(await claim(A,RA,"2027-01-03T19:10:01Z")).toEqual({state:"disabled"});
  const one=await claim(A,RA);expect(one.state).toBe("claimed");
  await call("select public.set_tender_open_nexus_daily($1,true) r",[B]);
  expect(await claim(B,RB)).toMatchObject({state:"duplicate",status:"running"});
  expect(await call("select public.claim_tender_open_nexus_hour() r")).toEqual({state:"disabled"});
  await call("select public.set_tender_open_nexus_daily($1,false) r",[A]);
  expect(await call("select public.finish_tender_open_nexus_hour($1,$2,'error','unknown',null,0,0,0,'[]'::jsonb) r",[one.windowStart,one.token])).toMatchObject({state:"cancelled"});
  expect(await call("select count(*)::int r from public.tender_open_nexus_public_notices")).toBe(0);
  for(const role of ["anon","authenticated"]){
    await db.exec(`reset role;set role ${role}`);
    await expect(call("select public.set_tender_open_nexus_daily($1,true) r",[A])).rejects.toMatchObject({code:"42501"});
    await expect(call("select public.claim_tender_open_nexus_daily($1,$2) r",[A,RA])).rejects.toMatchObject({code:"42501"});
  }
  await db.exec("reset role;set role service_role");
  await expect(claim(A,RA)).rejects.toMatchObject({code:"42501"});
 }finally{await db.close();}
},20000);
test("daily service fixture calls the official adapter only on a valid reservation, no retry",async()=>{
 const mock=vi.fn().mockResolvedValueOnce({data:{state:"disabled"},error:null})
 .mockResolvedValueOnce({data:{state:"claimed",windowStart:"2027-01-03T18:00:00Z",windowEnd:"2027-01-03T19:00:00Z",now,token:RA,previousWindowStart:null},error:null})
 .mockResolvedValueOnce({data:{state:"finished",status:"error",accepted:0},error:null})
 .mockResolvedValueOnce({data:{state:"duplicate",status:"error"},error:null});
 const get=vi.fn(async(_url:unknown)=>new Response("rate limit",{status:429}));
 const db={rpc:mock} as never;
 expect(await captureDailyOpenNexus(db,A,RA,get as typeof fetch)).toEqual({state:"disabled"});
 expect(get).not.toHaveBeenCalled();
 expect(await captureDailyOpenNexus(db,A,RA,get as typeof fetch)).toMatchObject({state:"finished",status:"error"});
 expect(get).toHaveBeenCalledTimes(1);expect(get.mock.calls[0][0]).toBe("https://platformazakupowa.pl/transakcje-ON-eksport.csv");
 expect(mock).toHaveBeenNthCalledWith(2,"claim_tender_open_nexus_daily",{p_workspace:A,p_run:RA});
 expect(await captureDailyOpenNexus(db,B,RB,get as typeof fetch)).toMatchObject({state:"duplicate",status:"error"});expect(get).toHaveBeenCalledTimes(1);
});
