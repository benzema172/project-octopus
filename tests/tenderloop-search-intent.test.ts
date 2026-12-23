import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {expect,test} from "vitest";
import {parseIndexQuery,indexRpcArgs,indexCursor} from "../lib/tenders/tender-index";
import {parseAgendaQuery,agendaRpcArgs} from "../lib/tenders/tender-agenda";
const a="10000000-0000-4000-8000-000000000001",b="10000000-0000-4000-8000-000000000002",now=new Date("2026-12-23T12:00Z");
test("closed terminology vocabulary expands scope, protects literal search, uses current scoped excerpts, preserves pagination and location",async()=>{
 const db=new PGlite(),profile={center_lat:52.808,center_lon:17.199,radius_km:40};
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
  for(const name of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql","20261222223000_tenderloop_deadline_agenda.sql","20261223131000_tenderloop_search_intent.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);
  async function add(workspace:string,title:string,lat=52.8){return (await db.query<{id:string}>("insert into public.tender_cases(workspace_id,title,source,external_id,latitude,longitude,offer_deadline,created_at) values($1,$2,'manual',$2,$3,17.2,'2027-01-02','2026-12-01') returning id",[workspace,title,lat])).rows[0].id;}
  const one=await add(a,"Modernizacja kolektora sanitarnego"),two=await add(a,"Budowa kompleksu"),stale=await add(a,"Inna inwestycja"),outside=await add(a,"Sieci kanalizacyjne",50),other=await add(b,"Kanalizacja w drugim obszarze"),hq=await add(a,"Naprawa dachu",50);
  await db.query("update public.tender_cases set buyer='Kanalizacja Wągrowiec' where id=$1",[hq]);
  async function doc(id:string,title:string,text:string,version:number,workspace=a){await db.query("insert into public.tender_documents(workspace_id,tender_id,title,content_excerpt,version,created_at) values($1,$2,$3,$4,$5,'2026-12-01')",[workspace,id,title,text,version]);}
  await doc(two,"SWZ","Zakres: odprowadzanie ścieków.",1);await doc(stale,"SWZ","Kanalizacja sanitarna",1);await doc(stale,"SWZ","Budowa dachu",2);await doc(other,"SWZ","Kanalizacja sanitarna",1,b);
  await db.exec("set role service_role");
  async function read(params:URLSearchParams){const q=parseIndexQuery(params,a,profile,now),args=indexRpcArgs(q);const rows=(await db.query<{result:{total:number;tenders:{id:string;title:string;created_at:string;search_reason:string}[]}}>("select public.read_tender_index("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") result",Object.values(args))).rows;return {q,...rows[0].result};}
  const p=new URLSearchParams("format=index&q=kanalizacja&limit=1");const result=await read(p);
  expect(result.total).toBe(2); expect(result.tenders.map(x=>x.id).sort()).toEqual([one,two].sort());
  expect(result.tenders.find(x=>x.id===two)?.search_reason).toMatch(/SWZ/);expect(result.tenders.find(x=>x.id===one)?.search_reason).toMatch(/branżowe/);
  p.set("cursor",indexCursor(result.q,result.tenders[0]));expect((await read(p)).tenders.map(x=>x.id)).toEqual([result.tenders[1].id]);
  expect((await read(new URLSearchParams("format=map&q=kanalizacja"))).total).toBe(2);
  expect((await read(new URLSearchParams({format:"index",q:"sieć kanalizacyjna"}))).total).toBe(2);
  expect((await read(new URLSearchParams("format=index&q=kanalizacja+Wągrowiec"))).total).toBe(0);
  expect((await read(new URLSearchParams("format=index&q=%25"))).total).toBe(0);
  expect((await read(new URLSearchParams("format=index&q=kanalizacja&location=outside"))).tenders.map(x=>x.id).sort()).toEqual([outside,hq].sort());
  const aq=agendaRpcArgs(parseAgendaQuery(new URLSearchParams("format=agenda&q=kanalizacja"),a,profile,now));const ag=(await db.query<{result:{total:number}}>("select public.read_tender_agenda("+Object.keys(aq).map((k,i)=>k+"=>$"+(i+1)).join(",")+") result",Object.values(aq))).rows[0].result;expect(ag.total).toBe(2);
  await db.exec("reset role;set role authenticated");await expect(read(new URLSearchParams("format=index&q=kanalizacja"))).rejects.toMatchObject({code:"42501"});
 }finally{await db.close();}
},20000);
