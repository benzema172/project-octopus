import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {parseRotationSettings} from "../lib/tenders/regional-rotation";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",c="10000000-0000-4000-8000-000000000003";
test("explicit rotation only; bounded valid scopes and cadence",()=>{
 expect(parseRotationSettings({enabled:false,provinces:[],windows:[],cadence_days:1})).toEqual({enabled:false,provinces:[],windows:[],cadence_days:1});
 expect(parseRotationSettings({enabled:true,provinces:["PL30","PL04"],windows:["recent","d51-60"],cadence_days:2})).toMatchObject({enabled:true,cadence_days:2});
 for(const v of [{enabled:true,provinces:[],windows:["recent"],cadence_days:1},{enabled:true,provinces:["PL30","PL30"],windows:["recent"],cadence_days:1},{enabled:true,provinces:["PL30"],windows:["d51-60","d51-60"],cadence_days:1},{enabled:true,provinces:["PL30"],windows:["bogus"],cadence_days:1},{enabled:true,provinces:["PL30"],windows:["recent"],cadence_days:0},{enabled:true,provinces:["PL30","PL02","PL04","PL06","PL08"],windows:["recent"],cadence_days:1},{}])expect(parseRotationSettings(v)).toBeNull();
});
test("rotation planner preserves OFF defaults and authentic scan evidence, global daily cap, cadence, fair rotation and private access",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
   create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;`);
  for(const name of ["20261221200000_tenderloop.sql","20261222214500_tenderloop_regional_claim.sql","20261222230000_tenderloop_regional_rotation.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2),($3)",[a,b,c]);
  await db.query("insert into public.tender_settings(workspace_id,enabled,sources) values($1,true,array['bzp']),($2,true,array['bzp']),($3,true,array['ted'])",[a,b,c]);
  await db.exec("set role service_role");
  const status=async(id:string)=>(await db.query<{r:Record<string,unknown>}>("select public.read_tender_rotation($1) r",[id])).rows[0].r;
  const candidate=async(at:string)=>(await db.query<{workspace_id:string;province:string;window_id:string;run_key:string}>("select * from public.tender_rotation_candidate($1)",[at])).rows[0]??null;
  expect(await status(a)).toMatchObject({settings:{enabled:false,provinces:[],windows:[],cadence_days:1},effectiveEnabled:false,lastDispatch:null,nextPlanned:null,coverage:[]});
  expect(await candidate("2026-12-01T11:00:00Z")).toBeNull();
  await db.query("insert into public.tender_regional_rotation(workspace_id,enabled,provinces,windows,cadence_days) values($1,true,array['PL30','PL04'],array['recent','d15-22'],2),($2,true,array['PL04'],array['recent'],1),($3,true,array['PL30'],array['recent'],1)",[a,b,c]);
  expect(await status(c)).toMatchObject({effectiveEnabled:false,nextPlanned:null});
  const first=await candidate("2026-12-01T11:00:00Z");
  expect(first).toMatchObject({workspace_id:a,province:"PL30",window_id:"recent",run_key:"regional:PL30:2026-12-01"});
  async function ledger(day:string,workspace:string,province:string,window:string,key:string){
   await db.query("insert into public.tender_regional_dispatches(dispatch_day,workspace_id,province,window_id,run_key) values($1,$2,$3,$4,$5)",[day,workspace,province,window,key]);
  }
  await ledger("2026-12-01",a,"PL30","recent",first!.run_key);
  expect(await candidate("2026-12-01T11:10:00Z")).toBeNull();
  await expect(ledger("2026-12-01",b,"PL04","recent","regional:PL04:2026-12-01")).rejects.toMatchObject({code:"23505"});
  expect(await status(a)).toMatchObject({lastDispatch:{dispatch_day:"2026-12-01",scan_status:null}});
  // One dispatch row, zero real scan records; it is not evidence of fetch.
  expect((await db.query<{n:number}>("select count(*)::int n from public.tender_scan_runs")).rows[0].n).toBe(0);
  expect(await candidate("2026-12-02T11:00:00Z")).toMatchObject({workspace_id:b,province:"PL04",window_id:"recent"});
  await ledger("2026-12-02",b,"PL04","recent","regional:PL04:2026-12-02");
  // Manual claim of first eligible scope same day; skip it, progress to other.
  await db.query("insert into public.tender_scan_runs(workspace_id,run_key,status,created_at,finished_at,summary) values($1,'regional:PL30:d15-22:2026-12-03','partial','2026-12-03T08:00:00Z','2026-12-03T08:01:00Z','{\"publicationFrom\":\"2026-11-11T00:00:00Z\"}')",[a]);
  expect(await candidate("2026-12-03T11:00:00Z")).toMatchObject({workspace_id:a,province:"PL04",window_id:"recent"});
  // Fresh scanner activity in any workspace conservatively suppresses automatic dispatch.
  await db.query("insert into public.tender_scan_runs(workspace_id,run_key,status,created_at) values($1,'manual:foo','running','2026-12-03T10:59:30Z')",[a]);
  expect(await candidate("2026-12-03T11:00:00Z")).toBeNull();
  await db.query("insert into public.tender_scan_runs(workspace_id,run_key,status,created_at,finished_at,summary) values($1,'regional:PL30:2026-12-01','ok','2026-12-01T11:00:00Z','2026-12-01T11:01:00Z','{\"publicationTo\":\"2026-12-01T11:00:00Z\"}')",[a]);
  expect(await status(a)).toMatchObject({lastDispatch:{scan_status:"ok"},coverage:expect.arrayContaining([expect.objectContaining({province:"PL30",window_id:"recent",status:"ok",created_at:expect.any(String),finished_at:expect.any(String),publication_from:null,publication_to:"2026-12-01T11:00:00Z",last_ok_finished_at:expect.any(String)}),expect.objectContaining({province:"PL30",window_id:"d15-22",status:"partial",created_at:expect.any(String),finished_at:expect.any(String),publication_from:"2026-11-11T00:00:00Z",publication_to:null,last_ok_finished_at:null})])});
  await db.query("update public.tender_regional_rotation set enabled=false where workspace_id=$1",[a]);
  expect(await status(a)).toMatchObject({effectiveEnabled:false,nextPlanned:null});
  expect(await candidate("2026-12-04T11:00:00Z")).toMatchObject({workspace_id:b});
  // Claim uses true DB clock. Off-window it always writes nothing; in-window
  // verify global daily dedup independently of preview time.
  const real=await db.query<{day:string;in_slot:boolean}>("select to_char(now() at time zone 'Europe/Warsaw','YYYY-MM-DD') as local_day,extract(hour from now() at time zone 'Europe/Warsaw')=12 in_slot");
  const claim=async()=>(await db.query<{r:unknown}>("select public.claim_tender_rotation_dispatch() r")).rows[0].r;
  if(real.rows[0].in_slot){
   const both=await Promise.all([claim(),claim()]);expect(both.filter(Boolean)).toHaveLength(1);
  }else expect(await claim()).toBeNull();
  await db.exec("reset role");
  await db.query("delete from public.workspaces where id=$1",[a]);
  await db.exec("set role service_role");
  expect(await candidate("2026-12-01T11:10:00Z")).toBeNull();
  expect((await db.query<{n:number}>("select count(*)::int n from public.tender_regional_dispatches where dispatch_day='2026-12-01' and workspace_id is null")).rows[0].n).toBe(1);
  for(const role of ["anon","authenticated"]){await db.exec("reset role;set role "+role);await expect(status(a)).rejects.toMatchObject({code:"42501"});await expect(claim()).rejects.toMatchObject({code:"42501"});await expect(candidate("2026-12-04T11:00:00Z")).rejects.toMatchObject({code:"42501"});}
 }finally{await db.close();}
},20000);
