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
  for(const name of ["20261221200000_tenderloop.sql","20261222090000_tenderloop_search_profile.sql","20261222210000_tenderloop_value.sql","20261222211500_tenderloop_geolocation_review.sql","20261222220000_tenderloop_multiple_worksites.sql","20261222221500_tenderloop_paginated_index.sql","20261222223000_tenderloop_deadline_agenda.sql","20261223131000_tenderloop_search_intent.sql","20261229100000_tender_search_source_identifier.sql","20261229110000_tender_search_worksite_labels.sql","20261229165000_tender_search_printed_bzp_number.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
  await db.query("insert into public.workspaces values($1),($2)",[a,b]);
  async function add(workspace:string,title:string,lat=52.8){return (await db.query<{id:string}>("insert into public.tender_cases(workspace_id,title,source,external_id,latitude,longitude,offer_deadline,created_at) values($1,$2,'manual',$2,$3,17.2,'2027-01-02','2026-12-01') returning id",[workspace,title,lat])).rows[0].id;}
  const one=await add(a,"Modernizacja kolektora sanitarnego"),two=await add(a,"Budowa kompleksu"),stale=await add(a,"Inna inwestycja"),outside=await add(a,"Sieci kanalizacyjne",50),other=await add(b,"Kanalizacja w drugim obszarze"),hq=await add(a,"Naprawa dachu",50);
  await db.query("update public.tender_cases set buyer='Kanalizacja Wągrowiec' where id=$1",[hq]);
  async function doc(id:string,title:string,text:string,version:number,workspace=a){await db.query("insert into public.tender_documents(workspace_id,tender_id,title,content_excerpt,version,created_at) values($1,$2,$3,$4,$5,'2026-12-01')",[workspace,id,title,text,version]);}
  await doc(two,"SWZ","Zakres: odprowadzanie ścieków.",1);await doc(stale,"SWZ","Kanalizacja sanitarna",1);await doc(stale,"SWZ","Budowa dachu",2);await doc(other,"SWZ","Kanalizacja sanitarna",1,b);
  const bzp=await add(a,"„Poprawa dostępu do małej infrastruktury publicznej poprzez zagospodarowanie terenu przy deptaku im. Ryszarda Surmy w Szamotułach”"),ted=await add(a,"Inne zamówienie europejskie");
  await db.query("update public.tender_cases set source='bzp',external_id='2026/BZP 00583920/01',reference='ocds-148610-8f64c246-7163-4704-bdc0-f1166ccdb05e' where id=$1",[bzp]);
  await db.query("update public.tender_cases set source='ted',external_id='884990-2026' where id=$1",[ted]);
  await db.query("update public.tender_cases set source='bzp',external_id='2026/BZP 00583920/01' where id=$1",[other]);
  const printed=await add(a,"Wykonanie przeglądów i napraw wraz z częściami zamiennymi klimatyzatorów w obiektach Szpitala Wojewódzkiego w Poznaniu");
  await db.query("update public.tender_cases set source='bzp',external_id='2026/BZP 00613801/01',reference='ocds-148610-2f860323-baf9-42ed-af72-cd2b3c17a3bf' where id=$1",[printed]);
  const campus=await add(a,"Roboty budowlane i instalacyjne dla jednostek organizacyjnych UAM"),partial=await add(a,"Remont obiektu wielomiejscowego");
  const point=(label:string,simc:string,lat:number,lon:number,accuracy:number)=>({label,simc,latitude:lat,longitude:lon,accuracy_km:accuracy,registry:"GUGiK UUG / PRG",source:"Część 1 – nieujawniona wskazówka źródłowa"});
  const points=[point("Poznań – Collegium Novum B, al. Niepodległości 4","0969400",52.4034706292237,16.9209149448845,0.1),point("Kołobrzeg – OWS, ul. T. Kościuszki 1","0950026",54.17972,15.5725,10),point("Słubice – osiedle domów studenckich UAM","0935736",52.35361,14.56722,10)];
  const setSites=async(id:string,sites:unknown,location:string)=>db.query("update public.tender_cases set latitude=null,longitude=null,location_review_status='multi_site',work_location=$2,worksite_set=$3 where id=$1",[id,location,sites]);
  await setSites(campus,{points,unresolved:[],completeness:"complete",expected_count:3},"Poznań (Collegium Novum), Kołobrzeg (OWS), Słubice (domy studenckie)");
  await setSites(partial,{points:[point("Wągrowiec – plac budowy","0970001",52.8,17.2,0.1)],unresolved:["nieustalony adres przy ulicy Niepodległości 4"],completeness:"partial",expected_count:2},"Wągrowiec");
  await db.exec("set role service_role");
  async function read(params:URLSearchParams){const q=parseIndexQuery(params,a,profile,now),args=indexRpcArgs(q);const rows=(await db.query<{result:{total:number;tenders:{id:string;title:string;created_at:string;search_reason:string}[]}}>("select public.read_tender_index("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") result",Object.values(args))).rows;return {q,...rows[0].result};}
  for(const [query,id] of [["2026/BZP 00583920/01",bzp],["2026/bzp 00583920/01",bzp],["884990-2026",ted]]){
    const found=await read(new URLSearchParams({format:"index",q:query,location:"all",phase:"all",deadline:"all"}));
    expect(found.tenders).toMatchObject([{id,search_reason:"Dokładny numer ogłoszenia źródłowego"}]);
    expect(found.total).toBe(1);
    expect((await read(new URLSearchParams({format:"map",q:query}))).total).toBe(1);
    const args=agendaRpcArgs(parseAgendaQuery(new URLSearchParams({format:"agenda",q:query}),a,profile,now));
    expect((await db.query<{result:{total:number}}>("select public.read_tender_agenda("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") result",Object.values(args))).rows[0].result.total).toBe(1);
  }
  // Actual PDF no. 00613801, p. 1 field 2.5 displays the publication number
  // without version; 2.6 separately states version 01.
  for(const query of ["2026/BZP 00613801","2026/bzp 00613801"]){
    const params=new URLSearchParams({format:"index",q:query,location:"all",phase:"all",deadline:"all"});
    const found=await read(params);
    expect(found.tenders).toMatchObject([{id:printed,search_reason:"Dokładny numer BZP z ogłoszenia (bez wersji)"}]);expect(found.total).toBe(1);
    expect((await read(new URLSearchParams({format:"map",q:query,location:"all"}))).total).toBe(1);
    const args=agendaRpcArgs(parseAgendaQuery(new URLSearchParams({format:"agenda",q:query,location:"all"}),a,profile,now));
    expect((await db.query<{result:{total:number}}>("select public.read_tender_agenda("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") result",Object.values(args))).rows[0].result.total).toBe(1);
  }
  expect((await db.query<{reason:string|null}>("select public.tender_intent_reason($1,$2,$3,$4,'','','','') as reason",[b,printed,now.toISOString(),"2026/BZP 00613801"])).rows[0].reason).toBeNull();
  for(const query of ["2026/BZP 0061380","2026/BZP 00613801/02","00613801","2026/BZP 006138010","2026/BZP 00613801/P"])expect((await read(new URLSearchParams({format:"index",q:query,location:"all",phase:"all",deadline:"all"}))).total).toBe(0);
  for(const query of ["2026/BZP 00583920/02","2026/BZP 0058392/01","884990-2025","00583920/01"])expect((await read(new URLSearchParams({format:"index",q:query,location:"all",phase:"all",deadline:"all"}))).total).toBe(0);
  expect((await db.query<{reason:string|null}>("select public.tender_intent_reason($1,$2,$3,$4,'','','','') as reason",[b,bzp,now.toISOString(),"2026/BZP 00583920/01"])).rows[0].reason).toBeNull();
  for(const query of ["Niepodległości 4","Niepodleglosci 4","al. Niepodległości 4","Kościuszki 1","Kosciuszki 1"]){
    const inquiry=new URLSearchParams({format:"index",q:query,location:"all",phase:"all",deadline:"all"});
    const found=await read(inquiry);
    expect(found.tenders).toMatchObject([{id:campus,search_reason:expect.stringMatching(/^Dopasowanie w zapisanym miejscu robót:/)}]);
    expect(found.total).toBe(1);
    expect((await read(new URLSearchParams({format:"map",q:query,location:"all"}))).total).toBe(1);
    const args=agendaRpcArgs(parseAgendaQuery(new URLSearchParams({format:"agenda",q:query,location:"all"}),a,profile,now));
    expect((await db.query<{result:{total:number}}>("select public.read_tender_agenda("+Object.keys(args).map((k,i)=>k+"=>$"+(i+1)).join(",")+") result",Object.values(args))).rows[0].result.total).toBe(1);
  }
  for(const query of ["Niepodległości 40","Niepodległości Kościuszki","nieujawniona wskazówka źródłowa","0970001","nieustalony adres"])expect((await read(new URLSearchParams({format:"index",q:query,location:"all",phase:"all",deadline:"all"}))).total).toBe(0);
  expect((await db.query<{reason:string|null}>("select public.tender_intent_reason($1,$2,$3,$4,'','','','') as reason",[b,campus,now.toISOString(),"Niepodległości 4"])).rows[0].reason).toBeNull();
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
