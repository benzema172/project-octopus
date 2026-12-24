import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";

test("source revision and history are one service-role transaction, with durable replay chronology",async()=>{
 const db=new PGlite(),workspace="10000000-0000-4000-8000-000000000001",other="10000000-0000-4000-8000-000000000002",id="10000000-0000-4000-8000-000000000003";
 const due="2027-01-05T08:00:00Z",next="2027-01-06T08:00:00Z",pub="2026-12-21T09:00:00Z";
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
  for(const file of ["20261221200000_tenderloop.sql","20261222224500_tenderloop_deferred_discovery.sql","20261224103000_tenderloop_atomic_source_revision.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[workspace,other]);
  await db.query("insert into public.tender_cases(id,workspace_id,title,source,external_id,reference,offer_deadline,published_at,source_revision_published_at) values($1,$2,'test','bzp','2026/BZP 00000001/01','R1',$3,'2026-12-10',$4)",[id,workspace,due,pub]);
  const apply=async(rev:string,at:string,declared:string|null,expected:string|null=null,expectedDue:string=due,ws=workspace)=>(await db.query<{r:{state:string;old_deadline?:string;new_deadline?:string}}>("select public.apply_tender_source_revision($1,$2,$3,$4,$5,$6,$7,$8,$9) r",[ws,id,expected,expectedDue,rev,at,declared,"https://example.test/notice","test"])).rows[0].r;
  const state=async()=> (await db.query<{revision_key:string|null;offer_deadline:string;events:number}>("select revision_key,offer_deadline::text,(select count(*)::int from public.tender_events where kind='source_change') events from public.tender_cases where id=$1",[id])).rows[0];
  await db.exec("set role service_role");
  expect(await apply("stale","2026-12-20T09:00:00Z",next)).toEqual({state:"duplicate"});
  expect(await apply("same",pub,next)).toEqual({state:"conflict"});
  expect(await apply("wrong","2026-12-22T09:00:00Z",next,null,due,other)).toEqual({state:"conflict"});
  expect(await apply("wrong","2026-12-22T09:00:00Z",next,"wrong")).toEqual({state:"conflict"});
  expect(await state()).toMatchObject({revision_key:null,events:0});
  await db.exec("reset role;create function public.reject_event() returns trigger language plpgsql as $$begin raise exception 'test audit failure';end$$;create trigger reject_event before insert on public.tender_events for each row execute function public.reject_event();set role service_role");
  await expect(apply("V2","2026-12-22T09:00:00Z",next)).rejects.toThrow("test audit failure");
  expect(await state()).toMatchObject({revision_key:null,events:0});expect((await state()).offer_deadline).toContain("2027-01-05");
  await db.exec("reset role;drop trigger reject_event on public.tender_events;set role service_role");
  expect(await apply("V2","2026-12-22T09:00:00Z",next)).toMatchObject({state:"applied"});
  expect(await apply("V2","2026-12-22T09:00:00Z",next)).toEqual({state:"duplicate"});
  expect(await apply("race","2026-12-23T09:00:00Z",due,null,due)).toEqual({state:"conflict"});
  expect(await state()).toMatchObject({revision_key:"V2",events:1});
  await db.query("insert into public.tender_events(workspace_id,tender_id,kind,detail,created_at) values($1,$2,'case_changed','{\"fields\":[\"offer_deadline\"]}','2026-12-24T10:00:00Z')",[workspace,id]);
  expect(await apply("V3","2026-12-23T09:00:00Z",due,"V2",next)).toEqual({state:"conflict"});
  expect(await apply("V4","2026-12-24T11:00:00Z",due,"V2",next)).toMatchObject({state:"applied"});
  expect(await state()).toMatchObject({revision_key:"V4",events:2});
  await db.exec("reset role;set role authenticated");
  await expect(apply("V5","2026-12-25T10:00:00Z",next,"V4")).rejects.toThrow();
 }finally{await db.close();}
},30000);
