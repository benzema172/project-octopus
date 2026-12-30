import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import { parseIndexQuery, indexRpcArgs } from "../lib/tenders/tender-index";
import { parseAgendaQuery, agendaRpcArgs } from "../lib/tenders/tender-agenda";

test("exact amendment and document identifier search across list, map and agenda", async()=>{
 const db=new PGlite();
 const a="10000000-0000-4000-8000-000000000001", b="10000000-0000-4000-8000-000000000002", now=new Date("2026-12-30T00:00Z");
 const profile={center_lat:52.808,center_lon:17.199,radius_km:60};
 try{
  await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create table public.workspaces(id uuid primary key);create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at=now();return new;end$$;");
  for(const name of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql","20261222223000_tenderloop_deadline_agenda.sql","20261223131000_tenderloop_search_intent.sql","20261229100000_tender_search_source_identifier.sql","20261229110000_tender_search_worksite_labels.sql","20261229165000_tender_search_printed_bzp_number.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
  await db.exec("alter table public.tender_cases add column source_revision_published_at timestamptz");
  const add=async(workspace:string,title:string,id:string,revisionDate:string|null,source="bzp")=>(await db.query<{id:string}>("insert into public.tender_cases(workspace_id,title,source,external_id,revision_key,source_revision_published_at,latitude,longitude,offer_deadline,created_at,status) values($1,$2,$5,$3,'2026/BZP 99999998/01',$4,52.8,17.2,'2027-01-09','2026-12-01','formal') returning id",[workspace,title,id,revisionDate,source])).rows[0].id;
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);
  const match=await add(a,"Synthetic construction","2026/BZP 99999991/01","2026-12-26"), future=await add(a,"Future","2026/BZP 99999992/01","2027-01-03"), foreign=await add(b,"Foreign","2026/BZP 99999991/01","2026-12-26"), manual=await add(a,"Manual","manual-id","2026-12-26","manual");
  async function doc(workspace:string,id:string,title:string,excerpt:string,version:number){await db.query("insert into public.tender_documents(workspace_id,tender_id,title,content_excerpt,version,created_at) values($1,$2,$3,$4,$5,'2026-12-27')",[workspace,id,title,excerpt,version]);}
  await doc(a,match,"SWZ","Nr sprawy: TEST.271.18.2026.AB – syntetyczny.",1);
  await doc(a,future,"SWZ","Nr sprawy: TEST.271.18.2026.AB2",1);
  await doc(a,manual,"SWZ","Nr sprawy: TEST.271.18.2026.AB",1);
  await doc(a,manual,"SWZ","Nowa wersja bez identyfikatora",2);
  await doc(b,foreign,"SWZ","Nr sprawy: TEST.271.18.2026.AB",1);
  await db.exec("set role service_role");
  const reason=async(workspace:string,id:string,q:string,date=now)=>(await db.query<{reason:string|null}>("select public.tender_intent_reason($1,$2,$3,$4,'','','','') reason",[workspace,id,date.toISOString(),q])).rows[0].reason;
  expect(await reason(a,match,"2026/BZP 99999998/01")).toBeNull();
  expect(await reason(a,match,"TEST.271.18.2026.AB")).toBeNull();
  await db.exec("reset role");
  await db.exec(await readFile(new URL("../supabase/migrations/20261230010000_tender_search_revision_reference.sql",import.meta.url),"utf8"));
  await db.exec("set role service_role");
  for(const [q,expected] of [["2026/BZP 99999998/01","Dokładny numer zapisanej aktualizacji BZP"],["2026/bzp 99999998","Dokładny numer zapisanej aktualizacji BZP"],["test.271.18.2026.ab","Dokładny identyfikator w zapisanym wyciągu: SWZ"]]){
   expect(await reason(a,match,q)).toBe(expected);
   for(const format of ["index","map","agenda"]){
    const params=new URLSearchParams({format,q,location:"all",phase:"all"});if(format!=="agenda")params.set("deadline","all");
    const args=format==="agenda"?agendaRpcArgs(parseAgendaQuery(params,a,profile,now)):indexRpcArgs(parseIndexQuery(params,a,profile,now));
    const result=(await db.query<{result:{total:number}}>("select public."+(format==="agenda"?"read_tender_agenda":"read_tender_index")+"("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") result",Object.values(args))).rows[0].result;
    expect(result.total).toBe(1);
   }
  }
  for(const q of ["2026/BZP 99999998/02","2026/BZP 9999999","TEST.271.18.2026","TEST.271.18.2026.A","TEST271182026AB","TEST.271.18.2026.AB/1"])expect(await reason(a,match,q)).toBeNull();
  expect(await reason(a,future,"2026/BZP 99999998/01")).toBeNull();
  expect(await reason(a,manual,"2026/BZP 99999998/01")).toBeNull();
  expect(await reason(a,manual,"TEST.271.18.2026.AB")).toBeNull();
  expect(await reason(a,foreign,"2026/BZP 99999998/01")).toBeNull();
  expect(await reason(b,match,"TEST.271.18.2026.AB")).toBeNull();
  expect(await reason(a,match,"TEST.271.18.2026.AB",new Date("2026-12-25"))).toBeNull();
  await db.exec("reset role;set role authenticated");
  await expect(reason(a,match,"2026/BZP 99999998/01")).rejects.toMatchObject({code:"42501"});
 } finally {await db.close();}
},20000);
